import { readFile, mkdir, writeFile, link, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { fetchRiotCatalog } from '../src/integrations/riot-catalog.mjs';
import { ingestMatchBatches } from '../src/collection/api-ingest.mjs';

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// Explicitly reviewed pairs. A Data Dragon version is not a TFT set number.
const APPROVED_CATALOGS = [{ setNumber: 19, bundleVersion: '16.24.1' }];
const CATALOG_LIMITS = { champions: 2000, items: 5000, traits: 2000, augments: 5000 };

function catalogReleaseId({ bundleVersion, locale }, setNumber) {
  if (!APPROVED_CATALOGS.some(pair => pair.setNumber === setNumber && pair.bundleVersion === bundleVersion)) {
    throw new Error('승인되지 않은 TFT 세트와 Data Dragon 번들 버전 조합입니다.');
  }
  if (typeof locale !== 'string' || !/^[a-z]{2}_[A-Z]{2}$/.test(locale)) throw new Error('언어 형식이 잘못되었습니다.');
  return `tft-set-${setNumber}-${bundleVersion}-${locale}`;
}

export function readSyncOptions(args) {
  const options = { apiBaseUrl: 'http://127.0.0.1:8080', platform: 'kr', locale: 'ko_KR' };
  const flags = { '--version': 'bundleVersion', '--set': 'setNumber', '--platform': 'platform', '--locale': 'locale', '--api': 'apiBaseUrl', '--catalog-sha256': 'catalogSha256' };
  for (let i = 0; i < args.length; i += 2) {
    const key = flags[args[i]];
    if (!Object.hasOwn(flags, args[i]) || !args[i + 1]) throw new Error(`허용된 인자: ${Object.keys(flags).join(', ')}`);
    options[key] = args[i + 1];
  }
  if (!/^\d+\.\d+\.\d+$/.test(options.bundleVersion ?? '')) throw new Error('검증할 --version을 지정하세요.');
  options.setNumber = Number(options.setNumber);
  if (!Number.isInteger(options.setNumber) || options.setNumber < 1) throw new Error('확인한 --set 번호를 지정하세요.');
  if (!/^[a-z0-9]{1,20}$/.test(options.platform)) throw new Error('플랫폼 형식이 잘못되었습니다.');
  catalogReleaseId(options, options.setNumber);
  if (options.catalogSha256 !== undefined && !/^[a-f0-9]{64}$/.test(options.catalogSha256)) throw new Error('카탈로그 SHA-256 형식이 잘못되었습니다.');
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

function assertCatalogEntries(kind, entries, bundleVersion) {
  if (!Array.isArray(entries) || entries.length > CATALOG_LIMITS[kind]) throw new Error(`${kind}: 카탈로그 항목 수가 올바르지 않습니다.`);
  const ids = new Set();
  for (const entry of entries) {
    if (typeof entry?.id !== 'string' || !entry.id.trim() || entry.id.length > 160 || ids.has(entry.id)
      || typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > 200) {
      throw new Error(`${kind}: 카탈로그 ID 또는 이름이 잘못되었거나 중복됐습니다.`);
    }
    ids.add(entry.id);
    if (entry.imageUrl != null && (typeof entry.imageUrl !== 'string' || entry.imageUrl.length > 2048
      || !entry.imageUrl.startsWith(`https://ddragon.leagueoflegends.com/cdn/${bundleVersion}/img/`))) {
      throw new Error(`${kind}: 이미지 주소 또는 번들 버전이 올바르지 않습니다.`);
    }
    if (kind === 'champions' && entry.cost != null && (!Number.isInteger(entry.cost) || entry.cost < 0 || entry.cost > 2_147_483_647)) {
      throw new Error('카탈로그 기물 비용이 올바르지 않습니다.');
    }
    if (kind === 'augments' && entry.description != null && (typeof entry.description !== 'string' || entry.description.length > 20_000)) {
      throw new Error('카탈로그 증강체 설명이 올바르지 않습니다.');
    }
  }
}

export function toApiCatalog(source, setNumber) {
  const releaseId = catalogReleaseId(source, setNumber);
  if (source.setNumber !== undefined && source.setNumber !== setNumber) throw new Error('원본 카탈로그의 세트 번호가 다릅니다.');
  if (source.source !== undefined && source.source !== 'Riot Data Dragon') throw new Error('원본 카탈로그 출처가 다릅니다.');
  // Old in-memory entry lists have no resource metadata. Never accept a mix
  // of verified and unversioned resources from the Data Dragon reader.
  const versioned = source.source !== undefined || Object.values(source.resources).some(resource =>
    Object.hasOwn(resource, 'resourceVersion') || Object.hasOwn(resource, 'sourceUrl'));
  const convert = (kind) => {
    const resource = source.resources[kind];
    if (versioned && resource?.resourceVersion !== source.bundleVersion) throw new Error(`${kind}: 카탈로그 리소스 버전이 다릅니다.`);
    const entries = resource.entries.map(entry => ({
      id: entry.id,
      name: entry.name,
      imageUrl: imageUrl(entry, source.bundleVersion, kind),
      ...(kind === 'champions' ? { cost: entry.cost ?? null } : {}),
      ...(kind === 'augments' ? { description: entry.description ?? null } : {}),
    }));
    assertCatalogEntries(kind, entries, source.bundleVersion);
    return entries;
  };
  return {
    releaseId,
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

// Same immutable fields and record order as CatalogService. JSON object key
// order and fetchedAt may differ on a cache hit; entry order is significant.
export function catalogContentHash(catalog) {
  const { releaseId, setNumber, bundleVersion, locale, source, champions, items, traits, augments, capabilities } = catalog;
  const content = [releaseId, setNumber, bundleVersion, locale, source, champions, items, traits, augments, capabilities];
  const fields = ['id', 'name', 'cost', 'imageUrl', 'description', 'synergyRules', 'gamePlannerCodes'];
  return createHash('sha256').update(JSON.stringify(content, fields)).digest('hex');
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
    const code = typeof result?.code === 'string' ? result.code : 'API_ERROR';
    const error = new Error(`서버 ${route}: HTTP ${response.status} (${code})`);
    error.status = response.status;
    error.code = code;
    if (code === 'INVALID_INPUT' && Array.isArray(result.details?.fields)) error.details = { fields: result.details.fields };
    throw error;
  }
  return result;
}

export async function syncApiData(options, { token = process.env.TFTGG_INGEST_TOKEN, log = console.log, dataDir = path.join(projectRoot, '.data') } = {}) {
  if (!token) throw new Error('TFTGG_INGEST_TOKEN을 서버 전용 환경에 설정하세요.');
  if (typeof options.platform !== 'string' || !/^[a-z0-9]{1,20}$/.test(options.platform)) throw new Error('플랫폼 형식이 잘못되었습니다.');
  const catalogDir = path.join(dataDir, 'catalog');
  const releaseId = catalogReleaseId(options, options.setNumber);
  const cachePath = path.join(catalogDir, `${releaseId}.json`);
  let catalog, cached = true;
  try { catalog = JSON.parse(await readFile(cachePath, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw new Error('카탈로그 캐시를 읽을 수 없습니다. 기존 파일을 확인하세요.');
    cached = false;
    catalog = toApiCatalog(await fetchRiotCatalog(options), options.setNumber);
  }
  if (catalog?.releaseId !== releaseId || catalog.setNumber !== options.setNumber || catalog.bundleVersion !== options.bundleVersion
    || catalog.locale !== options.locale || catalog.source !== 'Riot Data Dragon'
    || catalog.capabilities?.synergyRules !== false || catalog.capabilities?.gamePlannerCodes !== false) {
    throw new Error('카탈로그 캐시의 릴리스가 다릅니다.');
  }
  if (cached) {
    for (const kind of Object.keys(CATALOG_LIMITS)) assertCatalogEntries(kind, catalog[kind], options.bundleVersion);
  }
  const fetchedAt = Date.parse(catalog.fetchedAt);
  if (typeof catalog.fetchedAt !== 'string' || !/(?:Z|\+00:00)$/.test(catalog.fetchedAt)
    || !(fetchedAt >= Date.UTC(2019, 0, 1) && fetchedAt <= Date.UTC(2100, 0, 1))) throw new Error('카탈로그 수집 시각이 올바르지 않습니다.');
  if (!catalog.champions.length || !catalog.items.length) throw new Error('카탈로그 기물 또는 아이템 목록이 비어 있습니다.');
  const contentHash = catalogContentHash(catalog);
  log(JSON.stringify({ action: 'catalog-review', releaseId, cached, contentHash }));
  if (options.catalogSha256 !== undefined && options.catalogSha256 !== contentHash) throw new Error('검토한 카탈로그 SHA-256과 본문이 다릅니다.');
  if (!cached) {
    await mkdir(catalogDir, { recursive: true });
    const tempPath = `${cachePath}.${randomUUID()}.tmp`;
    // Publish only if still absent; a concurrent sync must not replace the release.
    try { await writeFile(tempPath, JSON.stringify(catalog), { flag: 'wx' }); await link(tempPath, cachePath); }
    finally { await unlink(tempPath).catch(() => {}); }
  }
  const catalogResult = await postInternal(options, 'catalog', catalog, token);
  log(JSON.stringify({ action: 'catalog-ingested', ...catalogResult }));
  const matchesPath = path.join(dataDir, 'riot', options.platform, 'matches.json');
  let dataset;
  try { dataset = JSON.parse(await readFile(matchesPath, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') { log('경기 파일이 없어 카탈로그만 적재했습니다. collect:riot 실행 후 다시 동기화하세요.'); return { catalog: catalogResult, matches: null }; }
    throw new Error('정규화 경기 파일을 읽을 수 없습니다.');
  }
  const destinationKey = createHash('sha256').update(options.apiBaseUrl).digest('hex').slice(0, 20);
  const stateDir = path.join(dataDir, 'api-sync', destinationKey);
  const conflictPath = path.join(stateDir, `${options.platform}-conflicts.json`);
  let quarantined;
  try { quarantined = JSON.parse(await readFile(conflictPath, 'utf8')).quarantined; }
  catch (error) {
    if (error.code !== 'ENOENT') throw new Error('적재 충돌 기록을 읽을 수 없습니다. 파일을 보존해 확인하세요.');
    quarantined = [];
  }
  if (!Array.isArray(quarantined)) throw new Error('적재 충돌 기록 형식이 올바르지 않습니다.');
  const result = await ingestMatchBatches(dataset, {
    platform: options.platform,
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
  if (result.quarantined || result.skippedQuarantined) log('적재 한도·검증 오류 또는 본문 충돌이 확인된 경기의 지문과 사유를 .data/api-sync에 기록했습니다. 원본과 비교해 확인하세요.');
  return { catalog: catalogResult, matches: result };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await syncApiData(readSyncOptions(process.argv.slice(2))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
