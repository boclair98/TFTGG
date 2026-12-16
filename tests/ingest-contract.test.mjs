import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { assertNormalizedMatch, buildCompositionStatistics, normalizeTftMatch } from '../src/collection/riot-match-data.mjs';
import { assertDataset, loadDataset, saveDatasetAtomic } from '../src/collection/riot-dataset.mjs';
import { collectRiotMatches } from '../src/collection/riot-collector.mjs';
import { createMatchBatches, ingestMatchBatches, snapshotFingerprint } from '../src/collection/api-ingest.mjs';
import { fetchRiotCatalog } from '../src/integrations/riot-catalog.mjs';
import { catalogContentHash, readSyncOptions, syncApiData, toApiCatalog } from '../scripts/sync-api-data.mjs';

const now = '2026-12-09T12:00:00.000Z';
const region = { platform: 'kr', routing: 'asia' };
const version = '16.24.1';
const syncArgs = ['--set', '19', '--version', version];

function raw(id) {
  return {
    metadata: { match_id: `KR_${id}` },
    info: {
      queue_id: 1100, tft_set_number: 19, game_version: 'synthetic', tft_game_type: 'standard',
      game_datetime: Date.parse(now), endOfGameResult: 'GameComplete',
      participants: Array.from({ length: 8 }, (_, index) => ({
        placement: index + 1, units: [{ character_id: 'Test_Unit', tier: 2, items: [10], itemNames: ['Test_Item'] }],
      })),
    },
  };
}

const normalize = payload => normalizeTftMatch(payload, { ...region, now });
const dataset = (...ids) => ({ schemaVersion: 1, ...region, matches: ids.map(id => normalize(raw(id))), excludedMatchIds: [] });
const receipt = batch => ({ inserted: batch.matches.length, duplicates: 0, boards: batch.matches.length * 8, groups: 1 });
const failure = (status, code, fields) => Object.assign(new Error('synthetic failure'), { status, code, details: { fields } });

function catalogSource() {
  const kinds = ['champions', 'items', 'traits', 'augments'];
  return {
    bundleVersion: version, locale: 'ko_KR', fetchedAt: now,
    resources: Object.fromEntries(kinds.map(kind => [kind, {
      resourceVersion: version, entries: [{ id: `Test_${kind}`, name: '합성 항목', cost: 1, image: { group: kind, full: 'test.png' } }],
    }])),
  };
}

async function sandbox(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'tftgg-ingest-contract-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  return { dataDir, token: 'synthetic-test-only', log: () => {} };
}

test('정규화는 Java 경기 DTO의 상한까지 정확히 보존하고 초과 값을 잘라 저장하지 않는다', () => {
  const payload = raw('1'.repeat(97));
  const info = payload.info;
  info.game_version = 'v'.repeat(200);
  info.tft_game_type = 'g'.repeat(100);
  info.tft_set_number = 2_147_483_647;
  info.endOfGameResult = 'e'.repeat(200);
  info.participants[0].units = Array(128).fill({
    character_id: 'c'.repeat(160), tier: 20, itemNames: Array(32).fill('i'.repeat(160)), items: Array(32).fill(Number.MAX_SAFE_INTEGER),
  });
  const match = normalize(payload);
  assert.equal(match.matchId.length, 100);
  assert.equal(match.participants[0].units.length, 128);
  assert.equal(match.participants[0].units[127].starLevel, 20);
  assert.equal(match.participants[0].units[127].itemIds[31], Number.MAX_SAFE_INTEGER);
  assert.equal(match.participants[0].units[127].itemNames[31].length, 160);
  for (const change of [
    (p, unit) => { unit.tier = 21; },
    (p, unit) => { unit.character_id = 'c'.repeat(161); },
    (p, unit) => { unit.itemNames = ['i'.repeat(161)]; },
    (p, unit) => { unit.itemNames = Array(33).fill('item'); },
    (p, unit) => { unit.items = Array(33).fill(1); },
    (p, unit) => { unit.items = [Number.MAX_SAFE_INTEGER + 1]; },
    (p, unit) => { p.info.participants[0].units = Array(129).fill(unit); },
    p => { p.metadata.match_id = `KR_${'1'.repeat(98)}`; },
    p => { p.info.tft_set_number = 2_147_483_648; },
    p => { p.info.game_version = 'v'.repeat(201); },
    p => { p.info.tft_game_type = 'g'.repeat(101); },
    p => { p.info.endOfGameResult = 'e'.repeat(201); },
    p => { p.info.gameCreation = p.info.game_datetime + 1; },
    p => { p.info.game_datetime += 1; },
  ]) {
    const invalid = raw(1);
    change(invalid, invalid.info.participants[0].units[0]);
    assert.throws(() => normalize(invalid), /한도|범위|숫자/);
  }
  const platform = 'a'.repeat(21);
  assert.throws(() => assertNormalizedMatch({ ...match, platform, matchId: `${platform}_1` }), /platform/);
  assert.throws(() => assertNormalizedMatch({ ...match, routing: 'r'.repeat(21) }), /routing/);
});

test('기존 캐시·누적 파일을 보존하고 위반 경기의 지문만 별도 기록해 재실행과 수정본을 구분한다', async t => {
  const run = await sandbox(t);
  const catalog = toApiCatalog(catalogSource(), 19);
  const options = readSyncOptions([...syncArgs, '--catalog-sha256', catalogContentHash(catalog)]);
  const cache = join(run.dataDir, 'catalog', `${catalog.releaseId}.json`);
  const matches = join(run.dataDir, 'riot', 'kr', 'matches.json');
  await mkdir(join(run.dataDir, 'catalog'));
  await mkdir(join(run.dataDir, 'riot', 'kr'), { recursive: true });
  const data = dataset(1, 2, 3, 4);
  data.matches[1].participants[0].units[0].starLevel = 21;
  data.matches[3].participants[1].units[0].itemNames = ['x'.repeat(161)];
  const original = JSON.stringify(data, null, 2);
  const originalCache = JSON.stringify(catalog, null, 2);
  await writeFile(cache, originalCache);
  await writeFile(matches, original);
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    const body = JSON.parse(request.body);
    if (url.endsWith('/catalog')) {
      assert.deepEqual(body, catalog);
      return Response.json({ releaseId: body.releaseId });
    }
    assert.ok(url.endsWith('/matches'));
    sent.push(body.matches.map(m => m.matchId));
    return Response.json(receipt(body));
  });
  const first = await syncApiData(options, run);
  assert.equal(first.matches.quarantined, 2);
  const second = await syncApiData(options, run);
  assert.equal(second.matches.skippedQuarantined, 2);
  assert.equal(second.matches.quarantined, 0);
  assert.deepEqual(sent, [['KR_1', 'KR_3'], ['KR_1', 'KR_3']]);
  assert.equal(await readFile(matches, 'utf8'), original);
  assert.equal(await readFile(cache, 'utf8'), originalCache);
  const [destination] = await readdir(join(run.dataDir, 'api-sync'));
  const file = join(run.dataDir, 'api-sync', destination, 'kr-conflicts.json');
  const { quarantined } = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(quarantined.map(q => [q.matchId, q.reason, q.field]), [
    ['KR_2', 'DTO_LIMIT', 'starLevel'], ['KR_4', 'DTO_LIMIT', 'itemNames'],
  ]);
  assert.equal(quarantined[0].fingerprint, snapshotFingerprint(data.matches[1]));
  assert.doesNotMatch(JSON.stringify(quarantined), /participants|Test_Unit|xxxxxx|synthetic-test-only/);
  data.matches[1].participants[0].units[0].starLevel = 20;
  data.matches[3].collectedAt = '2026-12-09T13:00:00.000Z';
  const fixed = await ingestMatchBatches(data, { quarantined, send: receipt });
  assert.equal(fixed.inserted, 3);
  assert.equal(fixed.skippedQuarantined, 1);
});

test('구형 한도 초과 경기 보존 후 다음 수집·저장·재개와 정상 경기 집계를 계속한다', async t => {
  const {dataDir} = await sandbox(t);
  const file = join(dataDir, 'matches.json');
  const original = dataset(1);
  original.matches[0].participants[0].units[0].starLevel = 21;
  await writeFile(file, JSON.stringify(original));
  const collected = await collectRiotMatches({
    dataset: await loadDataset(file, region), now: () => now,
    client: {
      getChallengerLeague: async () => ({entries:[{puuid:'test-only'}]}),
      getMatchIds: async () => ['KR_1','KR_2'],
      getMatch: async id => { assert.equal(id, 'KR_2'); return raw(2); },
    },
  });
  assert.equal(collected.report.counters.newMatches, 1);
  await saveDatasetAtomic(file, collected.dataset);
  const restored = await loadDataset(file, region);
  assert.deepEqual(restored.matches[0], original.matches[0]);
  const stats = buildCompositionStatistics(restored.matches);
  assert.equal(stats.excludedOutOfRange, 1);
  assert.equal(stats.totalBoards, 8);
  assert.equal(stats.totalMatches, 2);
  const result = await ingestMatchBatches(restored, { send: receipt, onConflict: record => assert.equal(record.field, 'starLevel') });
  assert.equal(result.inserted, 1);
  assert.equal(result.quarantined, 1);
  restored.matches[0].participants[7].extra = true;
  await assert.rejects(saveDatasetAtomic(file, restored), /스키마/);
  assert.deepEqual((await loadDataset(file, region)).matches[0], original.matches[0]);
});

test('새 수집 중 적재 한도를 넘는 경기만 제외하고 뒷경기까지 처리한다', async () => {
  const data = dataset();
  const requests = [];
  const client = {
    getChallengerLeague: async () => ({entries:[{puuid:'test-only'}]}),
    getMatchIds: async () => ['KR_1','KR_2','KR_3','KR_4','KR_5'],
    getMatch: async id => {
      requests.push(id);
      const payload = raw(id.slice(3));
      const participant = payload.info.participants[0];
      if (id === 'KR_1') participant.units[0].tier = 21;
      if (id === 'KR_2') participant.units = Array(129).fill(participant.units[0]);
      if (id === 'KR_3') participant.units[0].itemNames = Array(33).fill('Test_Item');
      if (id === 'KR_4') payload.info.game_version = 'v'.repeat(201);
      return payload;
    },
  };
  const { report } = await collectRiotMatches({client, dataset:data, now:()=>now});
  assert.equal(report.stopReason, null);
  assert.equal(report.counters.excludedOutOfRange, 4);
  assert.deepEqual(data.excludedMatchIds, ['KR_1','KR_2','KR_3','KR_4']);
  assert.deepEqual(assertDataset(data).matches.map(m=>m.matchId), ['KR_5']);
  assert.doesNotMatch(JSON.stringify(report), /KR_|test-only/);
  await collectRiotMatches({client, dataset:data, now:()=>now});
  assert.equal(requests.length, 5);
});

test('공백·비공개 표식과 안전 정수 초과를 경기별로 제외하며 구형 캐시도 같은 기준으로 집계한다',async()=>{
  const datasetFile=dataset();
  const client={
    getChallengerLeague:async()=>({entries:[{puuid:'test'}]}),
    getMatchIds:async()=>['KR_1','KR_2','KR_3','KR_4','KR_5'],
    getMatch:async id=>{
      const p=raw(id.slice(3)), unit=p.info.participants[0].units[0];
      if (id==='KR_1') unit.tier=Number.MAX_SAFE_INTEGER+1;
      if (id==='KR_2') p.info.tft_set_number=Number.MAX_SAFE_INTEGER+1;
      if (id==='KR_3') unit.itemNames=['DA_Deathblade '];
      if (id==='KR_4') unit.character_id='KR_123';
      return p;
    },
  };
  const {report}=await collectRiotMatches({client,dataset:datasetFile,now:()=>now});
  assert.equal(report.stopReason,null);
  assert.deepEqual(datasetFile.matches.map(m=>m.matchId),['KR_5']);
  assert.equal(report.counters.excludedOutOfRange,4);
  const old=dataset(6,7);
  old.matches[0].participants[0].units[0].itemNames=['DA_Deathblade '];
  assert.equal(buildCompositionStatistics(old.matches).totalBoards,8);
  const result=await ingestMatchBatches(old,{send:receipt});
  assert.equal(result.quarantined,1);
  assert.equal(result.inserted,1);
});

test('대소문자만 다른 경기 ID는 수집·저장·통계·적재에서 한 건이고 지문은 원문 기준이다', async () => {
  const data = dataset();
  data.excludedMatchIds = ['kr_2'];
  const requests = [];
  const client = {
    getChallengerLeague: async () => ({entries:[{puuid:'test-only'}]}),
    getMatchIds: async () => ['kr_1','KR_1','KR_2'],
    getMatch: async id => {
      requests.push(id);
      return {...raw(1),metadata:{match_id:'Kr_1'}};
    },
  };
  for (let i=0;i<2;i++) await collectRiotMatches({client, dataset:data, now:()=>now});
  assert.deepEqual(requests, ['kr_1']);
  assert.equal(assertDataset(data).matches[0].matchId,'Kr_1');
  assert.equal(buildCompositionStatistics(data.matches).totalBoards,8);
  assert.equal((await ingestMatchBatches(data,{send:receipt})).inserted,1);
  const alias = {...data.matches[0],matchId:'KR_1'};
  assert.notEqual(snapshotFingerprint(alias), snapshotFingerprint(data.matches[0]));
  const matches = [...data.matches,alias];
  assert.throws(()=>buildCompositionStatistics(matches), /충돌/);
  assert.throws(()=>assertDataset({...data,matches}), /중복/);
  assert.throws(()=>assertDataset({...data,excludedMatchIds:['kR_1']}), /충돌/);
  assert.throws(()=>assertDataset({...data,excludedMatchIds:['kr_2','KR_2']}), /중복/);
});

test('파일 구조·지역·중복·제외 ID 오류는 개별 상한 초과와 구분하고 전송·격리 전에 중단한다', async () => {
  for (const change of [
    d => { d.schemaVersion = 2; },
    d => { d.routing = 'europe'; },
    d => { d.matches[1].routing = 'europe'; },
    d => { d.matches[1].matchId = 'kr_1'; },
    d => { d.excludedMatchIds = ['kr_1']; },
    d => { d.matches[0].participants[7].puuid = 'synthetic'; },
  ]) {
    const data = dataset(1, 2);
    data.matches[0].gameVersion = 'v'.repeat(201);
    change(data);
    let calls = 0;
    await assert.rejects(ingestMatchBatches(data, { send: () => calls++, onConflict: () => calls++ }), /스키마|지역|중복|충돌/);
    assert.equal(calls, 0);
  }
});

test('단일 요청 바이트 경계는 UTF-8 봉투 포함이며 한도 초과 한 건만 분리한다', async () => {
  const small = dataset(1);
  const bytes = Buffer.byteLength(JSON.stringify(small));
  assert.deepEqual(createMatchBatches(small, { maxSingleBytes: bytes }), [small]);
  const data = dataset(1, 2, 3);
  const unit = { ...data.matches[1].participants[0].units[0], itemNames: Array(32).fill('가'.repeat(160)) };
  for (const p of data.matches[1].participants) p.units = Array(72).fill(unit);
  const rejected = [];
  const result = await ingestMatchBatches(data, {
    send: batch => {
      assert.deepEqual(batch.matches.map(m => m.matchId), ['KR_1', 'KR_3']);
      return receipt(batch);
    },
    onConflict: record => rejected.push(record),
  });
  assert.equal(result.inserted, 2);
  assert.deepEqual(rejected.map(q => [q.matchId, q.reason]), [['KR_2', 'PAYLOAD_TOO_LARGE']]);
});

test('서버 검증·크기 실패를 단건으로 재확인하고 나머지 경기와 다음 실행을 보존한다', async () => {
  const quarantined = [], singles = [];
  const result = await ingestMatchBatches(dataset(1, 2, 3, 4, 5), {
    send: batch => {
      const ids = batch.matches.map(m => m.matchId);
      if (ids.length === 1) singles.push(ids[0]);
      if (ids.includes('KR_2')) throw failure(400, 'INVALID_INPUT');
      if (ids.includes('KR_4')) throw failure(413, 'PAYLOAD_TOO_LARGE');
      return receipt(batch);
    },
    onConflict: value => quarantined.push(value),
  });
  assert.equal(result.inserted, 3);
  assert.equal(result.quarantined, 2);
  assert.ok(singles.includes('KR_2') && singles.includes('KR_4'));
  assert.deepEqual(quarantined.map(q => [q.matchId, q.reason]).sort(), [['KR_2', 'INVALID_INPUT'], ['KR_4', 'PAYLOAD_TOO_LARGE']]);
  const retry = await ingestMatchBatches(dataset(1, 2, 3, 4, 5), { quarantined, send: receipt });
  assert.equal(retry.skippedQuarantined, 2);
  const one = await ingestMatchBatches(dataset(6), {
    send: () => { throw failure(400, 'INVALID_INPUT', ['matches[0].participants[2].units[0].starLevel']); },
    onConflict: value => quarantined.push(value),
  });
  assert.equal(one.quarantined, 1);
});

test('인증·권한·락·요청 제한·서버 장애·공통 요청 오류로 경기를 영구 격리하지 않는다', async () => {
  const quarantined = [];
  for (const error of [
    failure(401, 'UNAUTHORIZED'), failure(403, 'FORBIDDEN'), failure(429, 'RATE_LIMIT'), failure(409, 'CONFLICT'),
    failure(400, 'INVALID_INPUT', ['routing']), failure(400, 'INVALID_INPUT'), failure(400, 'API_ERROR'),
    failure(413, 'INVALID_RESPONSE'), failure(500, 'INTERNAL_ERROR'), failure(503, 'DATA_INCONSISTENCY'), new Error('timeout'),
  ]) {
    await assert.rejects(ingestMatchBatches(dataset(1, 2), {
      send: () => { throw error; }, onConflict: value => quarantined.push(value),
    }), thrown => thrown === error);
  }
  assert.deepEqual(quarantined, []);
});

test('다른 배치의 성공이나 불완전한 적재 결과는 단건 오류의 근거로 쓰지 않는다', async () => {
  const quarantined = [];
  const onConflict = record => quarantined.push(record);
  const invalid = failure(400, 'INVALID_INPUT');
  const data = dataset(...Array.from({ length: 102 }, (_, index) => index + 1));
  await assert.rejects(ingestMatchBatches(data, {
    onConflict, send: batch => {
      if (batch.matches.length === 100) return receipt(batch);
      throw invalid;
    },
  }), error => error === invalid);
  await assert.rejects(ingestMatchBatches(dataset(1, 2), {
    onConflict, send: batch => {
      if (batch.matches[0].matchId === 'KR_1') throw invalid;
      return { ...receipt(batch), inserted: 0 };
    },
  }), /건수/);
  assert.deepEqual(quarantined, []);
});

test('수집 시각이 바로잡힌 경기는 동일 본문 지문의 이전 시각 오류로 차단하지 않는다', async () => {
  const data = dataset(1);
  const quarantined = [];
  data.matches[0].collectedAt = '2026-12-09T11:59:59.999Z';
  await ingestMatchBatches(data, { send: assert.fail, onConflict: value => quarantined.push(value) });
  assert.equal(quarantined[0].field, 'collectedAt');
  data.matches[0].collectedAt = now;
  assert.equal(snapshotFingerprint(data.matches[0]), quarantined[0].fingerprint);
  const result = await ingestMatchBatches(data, { send: receipt, quarantined });
  assert.equal(result.inserted, 1);
});

test('Data Dragon 응답 하나라도 요청 버전과 다르거나 버전이 없으면 전체 변환을 거부한다', async () => {
  for (const wrong of ['16.24.2', null, undefined]) {
    await assert.rejects(fetchRiotCatalog({
      bundleVersion: version,
      fetchImpl: async url => Response.json({
        version: url.endsWith('tft-trait.json') ? wrong : version, data: { item: { id: 'Test', name: '테스트' } },
      }),
    }), /traits.*버전/);
  }
  const source = catalogSource();
  source.resources.augments.resourceVersion = '16.23.1';
  assert.throws(() => toApiCatalog(source, 19), /augments.*버전/);
  delete source.resources.augments.resourceVersion;
  assert.throws(() => toApiCatalog(source, 19), /augments.*버전/);
  for (const resource of Object.values(source.resources)) delete resource.resourceVersion;
  assert.throws(() => toApiCatalog({ ...source, source: 'Riot Data Dragon' }, 19), /버전/);
});

test('승인한 세트·번들만 변환하고 기존 릴리스 ID와 독립적으로 불변 본문을 해시한다', () => {
  const source = catalogSource();
  assert.throws(() => toApiCatalog(source, 18), /승인/);
  assert.throws(() => toApiCatalog({ ...source, bundleVersion: '16.24.2' }, 19), /승인/);
  assert.throws(() => readSyncOptions(['--set', '20', '--version', version]), /승인/);
  assert.throws(() => readSyncOptions([...syncArgs, '--catalog-sha256', 'short']), /SHA-256/);
  const catalog = toApiCatalog(source, 19);
  const hash = catalogContentHash(catalog);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(catalog.releaseId, 'tft-set-19-16.24.1-ko_KR');
  assert.equal(Object.hasOwn(catalog, 'contentHash'), false);
  const later = { ...catalog, fetchedAt: '2026-12-10T00:00:00Z' };
  later.champions = catalog.champions.map(c => Object.fromEntries(Object.entries(c).reverse()));
  assert.equal(catalogContentHash(later), hash);
  source.resources.items.entries[0].name = '같은 버전, 다른 본문';
  assert.notEqual(catalogContentHash(toApiCatalog(source, 19)), hash);
  source.resources.items.entries[0].id = 'x'.repeat(161);
  assert.throws(() => toApiCatalog(source, 19), /ID/);
});

test('검토한 해시와 다른 신규·캐시 본문은 게시하지 않고 기존 캐시는 덮어쓰지 않는다', async t => {
  const run = await sandbox(t);
  const options = readSyncOptions(syncArgs);
  const logs = [];
  run.log = line => logs.push(line);
  let posts = 0, reads = 0;
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    if (request.method === 'POST') {
      posts++;
      return Response.json({ releaseId: JSON.parse(request.body).releaseId });
    }
    reads++;
    return Response.json({ version, data: { test: { id: 'Test', name: '합성 데이터' } } });
  });
  const wrong = { ...options, catalogSha256: '0'.repeat(64) };
  await assert.rejects(syncApiData(wrong, run), /SHA-256/);
  assert.deepEqual(await readdir(run.dataDir), []);
  assert.equal(posts, 0);
  const review = JSON.parse(logs[0]);
  assert.match(review.contentHash, /^[a-f0-9]{64}$/);
  await syncApiData({ ...options, catalogSha256: review.contentHash }, run);
  const cache = join(run.dataDir, 'catalog', `${review.releaseId}.json`);
  const original = await readFile(cache, 'utf8');
  assert.equal(catalogContentHash(JSON.parse(original)), review.contentHash);
  await assert.rejects(syncApiData(wrong, run), /SHA-256/);
  assert.equal(await readFile(cache, 'utf8'), original);
  const inconsistent = JSON.stringify({ ...JSON.parse(original), bundleVersion: '16.23.1' });
  await writeFile(cache, inconsistent);
  await assert.rejects(syncApiData(options, run), /릴리스/);
  assert.equal(await readFile(cache, 'utf8'), inconsistent);
  assert.equal(reads, 8);
  assert.equal(posts, 1);
});
