import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { fetchRiotCatalog } from '../src/integrations/riot-catalog.mjs';

const bundleVersion = '16.24.1';
const setNumber = 19;
const locale = 'ko_KR';
const releaseId = `tft-set-${setNumber}-${bundleVersion}-${locale}`;
const publicPath = `/tft-art/${bundleVersion}`;
const riotOrigin = 'https://ddragon.leagueoflegends.com';
const apiUrl = `http://127.0.0.1:8080/api/v1/catalog/${releaseId}`;
const groups = {
  champions: 'tft-champion',
  items: 'tft-item',
  traits: 'tft-trait',
  augments: 'tft-augment',
};
const shimmersId = 'DA_AllThatShimmers+';
const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const maxBytes = 1024 * 1024;
const concurrency = 8;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngEnd = Buffer.from('0000000049454e44ae426082', 'hex');

const lstat = (filename) => fs.lstat(filename).catch((error) => {
  if (error.code === 'ENOENT') return null;
  throw error;
});

async function directory(segments, create = false) {
  let current = projectRoot;
  for (const segment of segments) {
    current = path.join(current, segment);
    const info = await lstat(current);
    if (!info && create) {
      await fs.mkdir(current);
      continue;
    }
    if (!info?.isDirectory()) throw new Error(`일반 폴더가 아닙니다: ${current}`);
  }
  return current;
}

function asset(group, filename) {
  if (!Object.values(groups).includes(group)
      || typeof filename !== 'string'
      || !/^[A-Za-z0-9][A-Za-z0-9_.+\-]*\.png$/.test(filename)
      || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])\./i.test(filename)) {
    throw new Error(`허용 범위 밖의 이미지 파일: ${group}/${filename}`);
  }
  return {
    group,
    filename,
    remote: `${riotOrigin}/cdn/${bundleVersion}/img/${group}/${encodeURIComponent(filename)}`,
    local: `${publicPath}/${group}/${filename}`,
  };
}

async function readApiCatalog() {
  const response = await fetch(apiUrl, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`현재 카탈로그 조회 실패: HTTP ${response.status}`);
  const catalog = await response.json();
  if (catalog.releaseId !== releaseId || catalog.bundleVersion !== bundleVersion
      || catalog.setNumber !== setNumber || catalog.locale !== locale) {
    throw new Error('공식 그림의 릴리스와 앱 카탈로그 릴리스가 다릅니다.');
  }
  return catalog;
}

function makeArtIndex(official, catalog) {
  const images = new Map();
  const manifest = new Map();
  let shimmers = '';
  function include(image) {
    const diskKey = image.local.toLowerCase();
    const present = images.get(diskKey);
    if (present && present.remote !== image.remote) throw new Error(`대소문자 파일명 충돌: ${image.local}`);
    images.set(diskKey, image);
  }
  for (const [kind, group] of Object.entries(groups)) {
    const resource = official.resources[kind];
    if (resource.resourceVersion !== bundleVersion || !Array.isArray(catalog[kind])
        || catalog[kind].length !== resource.entries.length) {
      throw new Error(`카탈로그 항목 수 또는 버전 불일치: ${kind}`);
    }
    const officialEntries = new Map(resource.entries.map((entry) => [entry.id, entry]));
    for (const entry of catalog[kind]) {
      const source = officialEntries.get(entry.id);
      if (!source || source.name !== entry.name || source.image?.group !== group) {
        throw new Error(`카탈로그 항목 불일치: ${kind}/${entry.id}`);
      }
      const icon = asset(group, kind === 'champions' ? source.image.icon : source.image.full);
      include(icon);
      if (kind === 'augments' && entry.id === shimmersId) shimmers = icon.local;
      if (entry.imageUrl === null && kind === 'augments' && entry.id === shimmersId) continue;
      if (entry.imageUrl !== icon.remote) throw new Error(`카탈로그 그림 주소 불일치: ${kind}/${entry.id}`);
      const local = { icon: icon.local };
      if (kind === 'champions') {
        const splash = asset(group, source.image.full);
        include(splash);
        local.splash = splash.local;
      }
      manifest.set(entry.imageUrl, local);
    }
  }
  if (!shimmers) throw new Error('반짝이는 것들+ 공식 아이콘을 확인하지 못했습니다.');
  return { images: [...images.values()], manifest, shimmers };
}

function isPng(bytes) {
  return bytes.length >= 45 && bytes.length <= maxBytes
    && bytes.subarray(0, 8).equals(pngSignature)
    && bytes.readUInt32BE(8) === 13 && bytes.toString('ascii', 12, 16) === 'IHDR'
    && bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(16) <= 1024
    && bytes.readUInt32BE(20) > 0 && bytes.readUInt32BE(20) <= 1024
    && bytes.subarray(-12).equals(pngEnd);
}

async function downloadImage(image) {
  const response = await fetch(image.remote, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
  const contentType = response.headers.get('content-type')?.split(';')[0].toLowerCase();
  const length = Number(response.headers.get('content-length'));
  if (response.status !== 200 || contentType !== 'image/png' || !response.body || length > maxBytes) {
    await response.body?.cancel();
    throw new Error(`이미지 응답이 유효하지 않습니다 (HTTP ${response.status}, ${contentType ?? '타입 없음'}).`);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('이미지 용량 한도를 초과했습니다.');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks, total);
  if (!isPng(bytes)) throw new Error('PNG 서명, 헤더, 종료 정보가 올바르지 않습니다.');
  return bytes;
}

async function writeAtomically(filename, bytes) {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  const file = await fs.open(temporary, 'wx');
  try {
    try {
      await file.writeFile(bytes);
    } finally {
      await file.close();
    }
    await fs.rename(temporary, filename);
  } finally {
    await fs.unlink(temporary).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}

async function syncImages(images, output) {
  let next = 0;
  const statistics = { count: images.length, downloaded: 0, reused: 0, bytes: 0 };
  const failures = [];
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < images.length) {
      const image = images[next++];
      const filename = path.join(output, image.group, image.filename);
      try {
        const previous = await lstat(filename);
        if (previous && !previous.isFile()) throw new Error('일반 파일이 아닙니다.');
        if (previous && previous.size <= maxBytes && isPng(await fs.readFile(filename))) {
          statistics.reused++;
          statistics.bytes += previous.size;
          continue;
        }
        const bytes = await downloadImage(image);
        await writeAtomically(filename, bytes);
        statistics.downloaded++;
        statistics.bytes += bytes.length;
      } catch (error) {
        failures.push(`${image.group}/${image.filename}: ${error.message}`);
      }
    }
  }));
  if (failures.length) {
    console.error(failures.slice(0, 12).join('\n'));
    throw new Error(`이미지 ${failures.length}/${images.length}개 준비 실패. 정상 파일은 다음 실행에서 재사용합니다.`);
  }
  return statistics;
}

// A clean source checkout can restore the pinned art without a database or API key.
async function restoreArt() {
  const manifest = await fs.readFile(path.join(projectRoot, 'apps/desktop/src/tft-art.generated.ts'), 'utf8');
  const files = new Map();
  for (const [, local] of manifest.matchAll(/"(\/tft-art\/[^"]+)"/g)) {
    const [, , version, group, filename] = local.split('/');
    const image = asset(group, filename);
    if (version !== bundleVersion || image.local !== local) throw new Error('이미지 경로나 버전을 확인하세요.');
    files.set(local, image);
  }
  if (!files.size || !manifest.includes(releaseId)) throw new Error('이미지 목록을 확인하세요.');
  const segments = ['apps', 'desktop', 'public', 'tft-art', bundleVersion];
  const output = await directory(segments, true);
  await Promise.all(Object.values(groups).map(group => directory([...segments, group], true)));
  console.log(JSON.stringify({ releaseId, ...await syncImages([...files.values()], output) }));
}

async function main() {
  if (process.argv.includes('--restore')) return restoreArt();
  const [official, catalog] = await Promise.all([
    fetchRiotCatalog({ bundleVersion, locale, fetchImpl: (url, options) => fetch(url, { ...options, redirect: 'error' }) }),
    readApiCatalog(),
  ]);
  const { images, manifest, shimmers } = makeArtIndex(official, catalog);
  const artSegments = ['apps', 'desktop', 'public', 'tft-art', bundleVersion];
  const output = await directory(artSegments, true);
  await Promise.all(Object.values(groups).map((group) => directory([...artSegments, group], true)));
  const statistics = await syncImages(images, output);
  const sourceDirectory = await directory(['apps', 'desktop', 'src']);
  const manifestFile = path.join(sourceDirectory, 'tft-art.generated.ts');
  const rows = [...manifest.keys()].sort().map((remote) => `  ${JSON.stringify([remote, manifest.get(remote)])},`);
  const generated = [
    '// Generated by scripts/sync-tft-art.mjs from Riot Data Dragon.',
    `export const riotArtRelease = '${releaseId}';`,
    'export const riotArt = new Map<string, { icon: string; splash?: string }>([',
    ...rows,
    ']);',
    `export const shimmersArt: string = ${JSON.stringify(shimmers)};`,
    '',
  ].join('\n');
  const previous = await lstat(manifestFile);
  if (previous && !previous.isFile()) throw new Error('이미지 매핑 경로가 일반 파일이 아닙니다.');
  if (!previous || await fs.readFile(manifestFile, 'utf8') !== generated) {
    await writeAtomically(manifestFile, generated);
  }
  console.log(JSON.stringify({ releaseId, ...statistics, mapped: manifest.size, shimmers: true }));
}

main().catch((error) => {
  console.error(`TFT 이미지 준비 실패: ${error.message}`);
  process.exitCode = 1;
});
