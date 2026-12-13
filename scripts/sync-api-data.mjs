import { readFile, mkdir, writeFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { fetchRiotCatalog } from '../src/integrations/riot-catalog.mjs';
import { assertDataset } from '../src/collection/riot-dataset.mjs';
import { ingestMatchBatches } from '../src/collection/api-ingest.mjs';

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export function readSyncOptions(args) {
  const options = { apiBaseUrl: 'http://127.0.0.1:8080', platform: 'kr', locale: 'ko_KR' };
  const flags = { '--version': 'bundleVersion', '--set': 'setNumber', '--platform': 'platform', '--locale': 'locale', '--api': 'apiBaseUrl' };
  for (let i = 0; i < args.length; i += 2) {
    const key = flags[args[i]];
    if (!key || !args[i + 1]) throw new Error('허용된 인자: --version, --set, --platform, --locale, --api');
    options[key] = args[i + 1];
  }
  if (!/^\d+\.\d+\.\d+$/.test(options.bundleVersion ?? '')) throw new Error('검증할 --version을 지정하세요.');
  options.setNumber = Number(options.setNumber);
  if (!Number.isInteger(options.setNumber) || options.setNumber < 1) throw new Error('확인한 --set 번호를 지정하세요.');
  if (!/^[a-z0-9]+$/.test(options.platform)) throw new Error('플랫폼 형식이 잘못되었습니다.');
  if (!/^[a-z]{2}_[A-Z]{2}$/.test(options.locale)) throw new Error('언어 형식이 잘못되었습니다.');
  const url = new URL(options.apiBaseUrl);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash || !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) {
    throw new Error('API 주소는 HTTPS 또는 로컬 개발 HTTP 주소여야 합니다.');
  }
  options.apiBaseUrl = url.origin;
  return options;
}

function imageUrl(entry, bundleVersion, kind) {
  const image = entry.image;
  const file = kind === 'champions' ? (image?.icon ?? image?.full) : image?.full;
  if (typeof file !== 'string' || !file || !/^[a-zA-Z0-9_.-]+$/.test(file) || !/^[a-zA-Z0-9_-]+$/.test(image?.group ?? '')) return null;
  return `https://ddragon.leagueoflegends.com/cdn/${bundleVersion}/img/${image.group}/${file}`;
}

export function toApiCatalog(source, setNumber) {
  const convert = (kind) => source.resources[kind].entries.map(entry => ({
    id: entry.id,
    name: entry.name,
    imageUrl: imageUrl(entry, source.bundleVersion, kind),
    ...(kind === 'champions' ? { cost: Number.isFinite(entry.cost) ? entry.cost : null } : {}),
    ...(kind === 'augments' ? { description: typeof entry.description === 'string' ? entry.description : null } : {}),
  }));
  return {
    releaseId: `tft-set-${setNumber}-${source.bundleVersion}-${source.locale}`,
    setNumber,
    bundleVersion: source.bundleVersion,
    locale: source.locale,
    source: 'Riot Data Dragon',
    fetchedAt: source.fetchedAt,
    champions: convert('champions'),
    items: convert('items'),
    traits: convert('traits'),
    augments: convert('augments'),
    capabilities: { synergyRules: false, gamePlannerCodes: false },
  };
}

export async function postInternal(options, route, body, token) {
  const response = await fetch(`${options.apiBaseUrl}/api/internal/${route}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60_000),
    headers: { 'Content-Type': 'application/json', 'X-Ingest-Token': token },
    body: JSON.stringify(body),
  });
  let result;
  try { result = await response.json(); } catch {
    const error = new Error(`서버 ${route}: HTTP ${response.status}, JSON 응답 없음`);
    error.status = response.status;
    error.code = 'INVALID_RESPONSE';
    throw error;
  }
  if (!response.ok) {
    const error = new Error(`서버 ${route}: HTTP ${response.status} (${typeof result.code === 'string' ? result.code : 'API_ERROR'})`);
    error.status = response.status;
    error.code = typeof result.code === 'string' ? result.code : 'API_ERROR';
    throw error;
  }
  return result;
}

export async function syncApiData(options, { token = process.env.TFTGG_INGEST_TOKEN, log = console.log } = {}) {
  if (!token) throw new Error('TFTGG_INGEST_TOKEN을 서버 전용 환경에 설정하세요.');
  const catalogDir = path.join(projectRoot, '.data', 'catalog');
  const releaseId = `tft-set-${options.setNumber}-${options.bundleVersion}-${options.locale}`;
  const cachePath = path.join(catalogDir, `${releaseId}.json`);
  let catalog;
  try { catalog = JSON.parse(await readFile(cachePath, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw new Error('카탈로그 캐시를 읽을 수 없습니다. 기존 파일을 확인하세요.');
    catalog = toApiCatalog(await fetchRiotCatalog(options), options.setNumber);
    await mkdir(catalogDir, { recursive: true });
    const tempPath = `${cachePath}.${process.pid}.tmp`;
    try { await writeFile(tempPath, JSON.stringify(catalog), { flag: 'wx' }); await rename(tempPath, cachePath); }
    finally { await unlink(tempPath).catch(() => {}); }
  }
  if (catalog.releaseId !== releaseId || catalog.setNumber !== options.setNumber) throw new Error('카탈로그 캐시의 릴리스가 다릅니다.');
  const catalogResult = await postInternal(options, 'catalog', catalog, token);
  log(JSON.stringify({ action: 'catalog-ingested', ...catalogResult }));
  const matchesPath = path.join(projectRoot, '.data', 'riot', options.platform, 'matches.json');
  let dataset;
  try { dataset = JSON.parse(await readFile(matchesPath, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') { log('경기 파일이 없어 카탈로그만 적재했습니다. collect:riot 실행 후 다시 동기화하세요.'); return { catalog: catalogResult, matches: null }; }
    throw new Error('정규화 경기 파일을 읽을 수 없습니다.');
  }
  assertDataset(dataset);
  const destinationKey = createHash('sha256').update(options.apiBaseUrl).digest('hex').slice(0, 20);
  const stateDir = path.join(projectRoot, '.data', 'api-sync', destinationKey);
  const conflictPath = path.join(stateDir, `${options.platform}-conflicts.json`);
  let quarantined;
  try { quarantined = JSON.parse(await readFile(conflictPath, 'utf8')).quarantined; }
  catch (error) {
    if (error.code !== 'ENOENT') throw new Error('적재 충돌 기록을 읽을 수 없습니다. 파일을 보존해 확인하세요.');
    quarantined = [];
  }
  if (!Array.isArray(quarantined)) throw new Error('적재 충돌 기록 형식이 올바르지 않습니다.');
  const result = await ingestMatchBatches(dataset, {
    send: batch => postInternal(options, 'matches', batch, token),
    quarantined,
    onConflict: async conflict => {
      quarantined.push(conflict);
      await mkdir(stateDir, { recursive: true });
      const tempPath = `${conflictPath}.${process.pid}.tmp`;
      try {
        await writeFile(tempPath, JSON.stringify({ quarantined, updatedAt: new Date().toISOString() }), { flag: 'wx' });
        await rename(tempPath, conflictPath);
      } finally { await unlink(tempPath).catch(() => {}); }
    },
  });
  log(JSON.stringify({ action: 'matches-ingested', ...result }));
  if (result.quarantined || result.skippedQuarantined) log('서버와 본문이 충돌한 경기는 .data/api-sync에 격리 기록했습니다. 원본을 비교해 수동으로 해결해야 합니다. 다른 경기는 계속 적재합니다.');
  return { catalog: catalogResult, matches: result };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await syncApiData(readSyncOptions(process.argv.slice(2))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
