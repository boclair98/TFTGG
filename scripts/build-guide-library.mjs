import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, rm, rmdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { loadDataset, writeJsonAtomic } from '../src/collection/riot-dataset.mjs';
import { assertNormalizedMatch } from '../src/collection/riot-match-data.mjs';

const libraryPath = fileURLToPath(new URL('../apps/desktop/src/guide-library.json',import.meta.url));
const matchesPath = fileURLToPath(new URL('../.data/riot/kr/matches.json',import.meta.url));
const pageSize = 100;

// Java Instants can have more precision than Date.parse (e.g. PostgreSQL microseconds).
function instant(value) {
  const parts = typeof value === 'string' &&
    /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(value);
  assert(parts && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(parts[1]),
    '공략 자료의 UTC 시각이 없거나 잘못되었습니다.');
  return parts[1] + '.' + (parts[2] ?? '').padEnd(9,'0');
}

function guideScope(gameVersion) {
  // The catalog bundle and the TFT patch label are not client build identifiers.
  const build = /^(?:Version )?([1-9]\d?\.\d{1,2})\.\d+\.[1-9]\d*(?: \([A-Z][a-z]{2} {1,2}\d{1,2} \d{4}\/\d\d:\d\d:\d\d\) \[PUBLIC\] <Releases\/\1>)?$/;
  assert(typeof gameVersion === 'string' && gameVersion.length <= 200 && build.test(gameVersion),
    '검수한 전체 클라이언트 빌드 원문을 TFTGG_GUIDE_GAME_VERSION으로 지정하세요.');
  return {platform:'kr', routing:'asia', queueId:1100, setNumber:19, gameVersion, gameType:'standard'};
}

function inScope(row, scope) {
  return row.platform === scope.platform && row.queueId === scope.queueId && row.setNumber === scope.setNumber
    && row.gameVersion === scope.gameVersion && row.gameType === scope.gameType;
}

// The public API cannot attest to the origin of matches. Cross-check the actual
// published observations against the same normalized input used by sync-api-data.
async function collectedBoards(datasetPath, scope, items) {
  const {matches} = await loadDataset(datasetPath, scope);
  const groups = new Map();
  const increment = (counts, key) => counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const match of matches) {
    if (!inScope(match, scope) || match.providerEndOfGameResult !== 'GameComplete') continue;
    assertNormalizedMatch(match);
    for (const {units, placement} of match.participants) {
      if (!units.length) continue;
      const unitIds = units.map(unit=>unit.characterId).sort();
      // Same composition key as MatchIngestService, including routing and duplicate units.
      const id = createHash('sha256').update(JSON.stringify([match.platform, match.routing, match.queueId,
        match.setNumber, match.gameVersion, match.gameType, unitIds])).digest('hex');
      const group = groups.get(id) ?? {unitIds, firstPlayedAt:match.playedAt, lastPlayedAt:match.playedAt,
        finishes:Array(8).fill(0), stars:new Map(), equipment:new Map()};
      // loadDataset requires canonical UTC millisecond strings.
      if (match.playedAt < group.firstPlayedAt) group.firstPlayedAt = match.playedAt;
      if (match.playedAt > group.lastPlayedAt) group.lastPlayedAt = match.playedAt;
      group.finishes[placement-1]++;
      for (const {characterId, starLevel, itemNames} of units) {
        if (starLevel <= 4) increment(group.stars, JSON.stringify([characterId,starLevel]));
        for (const item of new Set(itemNames)) {
          if (items.has(item)) increment(group.equipment, JSON.stringify([characterId,item]));
        }
      }
      groups.set(id, group);
    }
  }
  return groups;
}

function checkFrequency(counts, key, instances) {
  const pair = JSON.stringify(key);
  assert(counts.get(pair) === instances, '로컬 수집본과 별 또는 장비 관측이 다릅니다.');
  counts.delete(pair);
}

function makeDeck(row, detail, source, items, asOf, previous) {
  const {id, unitIds, sampleBoards} = row;
  assert.deepEqual(detail.composition, row);
  assert(detail.observedBoards === sampleBoards && detail.detailCoverage?.status === 'complete'
    && detail.detailCoverage.missingBoards === 0, '조합의 상세 관측이 불완전합니다.');
  const {firstPlayedAt, lastPlayedAt} = detail.observationPeriod ?? {};
  const first = instant(firstPlayedAt), last = instant(lastPlayedAt);
  assert(first <= last && last <= instant(asOf), '경기 관측 기간과 서버 적재 시각이 맞지 않습니다.');
  if (previous?.observationPeriod) {
    const oldFirst = instant(previous.observationPeriod.firstPlayedAt);
    const oldLast = instant(previous.observationPeriod.lastPlayedAt);
    assert(first <= oldFirst && last >= oldLast && (sampleBoards > previous.sampleBoards ||
      (first === oldFirst && last === oldLast)), '기존 조합의 관측 기간이 축소되거나 바뀌었습니다.');
  }
  assert(first === instant(source.firstPlayedAt) && last === instant(source.lastPlayedAt),
    '로컬 수집본과 경기 관측 기간이 다릅니다.');
  const finishes = Array(8).fill(0);
  const places = new Set();
  for (const {placement, boards} of detail.placements) {
    assert(Number.isInteger(placement) && placement >= 1 && placement <= 8 && !places.has(placement));
    assert(Number.isSafeInteger(boards) && boards >= 0);
    places.add(placement);
    finishes[placement-1] = boards;
  }
  const sum = list => list.reduce((total, n) => total + n, 0);
  assert(sum(finishes) === sampleBoards);
  assert.deepEqual(finishes, source.finishes, '로컬 수집본과 순위 관측이 다릅니다.');
  assert(Math.abs(sum(finishes.map((n,i)=>n*(i+1))) / sampleBoards - row.averagePlacement) < 1e-6);
  assert(Math.abs(sum(finishes.slice(0,4)) / sampleBoards - row.top4Rate) < 1e-6);
  assert(Math.abs(finishes[0] / sampleBoards - row.winRate) < 1e-6);
  const stars = [];
  const equipment = [];
  for (const unit of detail.units) {
    const {knownInstances, items: observations} = unit.equipment;
    assert(unitIds.includes(unit.characterId));
    for (const {starLevel, instances} of unit.starLevels) {
      if (!Number.isSafeInteger(starLevel) || starLevel < 1 || starLevel > 4) continue;
      assert(Number.isSafeInteger(instances) && instances > 0 && instances <= unit.sampleInstances);
      checkFrequency(source.stars, [unit.characterId,starLevel], instances);
      stars.push({champion:unit.characterId, starLevel, instances});
    }
    for (const {idType, itemId, instances} of observations) {
      if (idType !== 'name' || !items.has(itemId)) continue;
      assert(Number.isSafeInteger(instances) && instances > 0 && instances <= knownInstances);
      checkFrequency(source.equipment, [unit.characterId,itemId], instances);
      equipment.push({champion:unit.characterId,item:itemId,count:instances});
    }
  }
  assert(!source.stars.size && !source.equipment.size, '로컬 수집본의 별 또는 장비 관측이 누락됐습니다.');
  equipment.sort((a,b)=>b.count-a.count || a.item.localeCompare(b.item));
  return {id, unitIds, sampleBoards, observationPeriod:{firstPlayedAt,lastPlayedAt}, equipment, finishes, stars};
}

function observationPeriod(decks) {
  let {firstPlayedAt, lastPlayedAt} = decks[0].observationPeriod;
  for (const {observationPeriod:period} of decks) {
    if (instant(period.firstPlayedAt) < instant(firstPlayedAt)) firstPlayedAt = period.firstPlayedAt;
    if (instant(period.lastPlayedAt) > instant(lastPlayedAt)) lastPlayedAt = period.lastPlayedAt;
  }
  return {firstPlayedAt, lastPlayedAt};
}

async function readExisting(output) {
  try { return await readFile(output,'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function releaseWriter(directory, owner) {
  // A racing recovery might already have replaced the directory. Only unlink
  // this writer's unique name; rmdir cannot remove a new nonempty claim.
  if (owner) await rm(join(directory,owner),{force:true});
  try { await rmdir(directory); }
  catch (error) { if (!['ENOENT','ENOTEMPTY','EEXIST'].includes(error.code)) throw error; }
}

async function claimWriter(staging, lock) {
  try { return await rename(staging,lock); }
  catch (error) {
    if (!['EEXIST','ENOTEMPTY','EPERM','EACCES'].includes(error.code)) throw error;
    const files = await readdir(lock).catch(cause => {
      if (cause.code === 'ENOENT') return [];
      throw cause;
    });
    if (files.length) {
      const owner = files.length === 1 && /^([1-9]\d{0,9})-[a-f0-9-]{36}\.tmp$/.exec(files[0]);
      if (!owner) throw new Error('공략 게시 잠금의 소유자를 확인할 수 없습니다.');
      try {
        process.kill(Number(owner[1]),0);
        throw new Error('다른 작업이 공략을 게시하고 있습니다.');
      } catch (cause) {
        if (cause.code !== 'ESRCH') throw cause;
      }
    }
    await releaseWriter(lock,files[0]);
    await rename(staging,lock);
  }
}

async function publish(output, existing, data) {
  // Publish a nonempty directory as the claim, so a crash cannot leave a
  // partial PID or an anonymous shared temp file blocking the next refresh.
  const owner = `${process.pid}-${randomUUID()}.tmp`;
  const staging = `${output}.${owner}`;
  const lock = `${output}.publishing`;
  await mkdir(staging);
  let directory = staging;
  try {
    const file = await open(join(staging,owner),'wx');
    try { await file.writeFile(JSON.stringify(data)); await file.sync(); }
    finally { await file.close(); }
    await claimWriter(staging,lock);
    directory = lock;
    assert(await readExisting(output) === existing, '생성 중 기존 공략이 변경되어 갱신을 보류합니다.');
    await rename(join(lock,owner),output);
  } finally { await releaseWriter(directory,owner); }
}

export async function buildGuideLibrary({apiBaseUrl='http://127.0.0.1:8080', output=libraryPath,
  datasetPath=matchesPath, gameVersion=process.env.TFTGG_GUIDE_GAME_VERSION}={}) {
  // All callers (including the worker's refresh:true) use the same safeguards.
  const existing = await readExisting(output);
  const previous = existing === undefined ? null : JSON.parse(existing);
  if (existing !== undefined) assert(previous?.decks?.length, '기존 공략 파일이 잘못되었습니다.');
  const scope = guideScope(gameVersion ?? previous?.scope?.gameVersion);
  if (previous && Object.hasOwn(previous,'scope')) {
    assert.deepEqual(previous.scope, scope, '기존 공략과 다른 범위는 별도 파일로 검수하세요.');
    assert.deepEqual(previous.observationPeriod, observationPeriod(previous.decks), '기존 공략의 관측 기간이 잘못되었습니다.');
  }
  async function read(path) {
    const response = await fetch(apiBaseUrl + '/api/v1/' + path, {signal:AbortSignal.timeout(30000), redirect:'error'});
    if (!response.ok) throw new Error('공략 자료 조회 실패 ' + response.status);
    return response.json();
  }
  const catalog = await read('catalog');
  const {releaseId, setNumber, bundleVersion, locale} = catalog;
  assert(releaseId === 'tft-set-19-16.24.1-ko_KR' && setNumber === scope.setNumber && bundleVersion === '16.24.1'
    && locale === 'ko_KR' && catalog.source === 'Riot Data Dragon', '검수한 카탈로그 릴리스 또는 출처와 다릅니다.');
  const entry = ({id,name,imageUrl}) => ({id,name,imageUrl});
  const bundle = {releaseId,setNumber,bundleVersion,locale,
    champions:catalog.champions.map(c=>({...entry(c),cost:c.cost})),items:catalog.items.map(entry)};
  const champions = new Set(catalog.champions.map(c => c.id));
  const items = new Set(catalog.items.map(i => i.id));
  const fetchPage = page => read(`compositions?page=${page}&size=${pageSize}&sort=sample`);
  const first = await fetchPage(0);
  const asOf = first.dataSummary.lastIngestedAt;
  const timestamp = instant(asOf);
  if (previous && timestamp <= instant(previous.asOf)) return false;
  const {totalElements, totalPages, dataSummary} = first;
  // Other builds advance the server-wide timestamp. Remember a successful
  // no-op separately so the bundled snapshot and model version stay stable.
  const checkpoint=`${datasetPath}.guide-verified.json`;
  const verified=previous?.scope && createHash('sha256').update(JSON.stringify([
    apiBaseUrl,resolve(output),scope,bundle,dataSummary,existing,
  ])).digest('hex');
  if (verified && (await readExisting(checkpoint))?.trim()===JSON.stringify(verified)) return false;
  assert(Number.isSafeInteger(totalElements) && totalElements > 0 && totalElements === dataSummary.groups
    && totalPages === Math.ceil(totalElements / pageSize));
  const groups = [];
  for (let page=0; page<totalPages; page++) {
    const current = page === 0 ? first : await fetchPage(page);
    assert.deepEqual(current.dataSummary, dataSummary);
    assert(current.page === page && current.size === pageSize && current.totalPages === totalPages
      && current.totalElements === totalElements && current.items.length === Math.min(pageSize,totalElements-groups.length));
    groups.push(...current.items);
  }
  assert.equal(groups.length, totalElements);
  assert.equal(new Set(groups.map(g=>g.id)).size, totalElements);
  assert(groups.every(g=>Number.isSafeInteger(g.sampleBoards) && g.sampleBoards > 0));
  assert.equal(groups.reduce((n,g)=>n+g.sampleBoards,0),dataSummary.boards);
  const rows = groups.filter(row=>inScope(row,scope));
  if (previous) {
    assert(isDeepStrictEqual(previous.catalog,bundle), '기존 카탈로그의 내용이 바뀌어 검수가 필요합니다.');
    const counts = new Map(rows.map(row=>[row.id,row.sampleBoards]));
    assert(previous.decks.every(deck=>counts.get(deck.id)>=deck.sampleBoards),
      '기존 조합 또는 표본이 빠져 공략 갱신을 보류합니다.');
  }
  assert(rows.length > 0, '지정한 빌드의 한국 표준 랭크 관측이 없습니다.');
  const source = await collectedBoards(datasetPath,scope,items);
  assert(source.size === rows.length && rows.every(row=>isDeepStrictEqual(source.get(row.id)?.unitIds,row.unitIds)),
    '지정한 범위의 로컬 수집본과 서버 조합이 일치하지 않습니다.');
  const oldDecks = new Map(previous?.decks.map(deck=>[deck.id,deck]));
  const decks = [];
  for (let index=0; index<rows.length; index+=5) {
    decks.push(...await Promise.all(rows.slice(index,index+5).map(async row => {
      const {id, unitIds} = row;
      assert(/^[a-f0-9]{64}$/.test(id));
      assert(unitIds.length && unitIds.length <= 28 && unitIds.every(key=>champions.has(key)));
      const detail = await read('compositions/' + id + '/insights');
      return makeDeck(row,detail,source.get(id),items,asOf,oldDecks.get(id));
    })));
  }
  assert.deepEqual((await fetchPage(0)).dataSummary, dataSummary);
  if (verified && isDeepStrictEqual(previous.decks,decks)) {
    assert(await readExisting(output)===existing,'생성 중 기존 공략이 변경되어 갱신을 보류합니다.');
    await writeJsonAtomic(checkpoint,verified);
    return false;
  }
  const data = {asOf, scope, observationPeriod:observationPeriod(decks), catalog:bundle, decks};
  await publish(output,existing,data);
  console.log({decks:decks.length, withGear:decks.filter(d=>d.equipment.length).length, asOf, observationPeriod:data.observationPeriod});
  return true;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) await buildGuideLibrary();
