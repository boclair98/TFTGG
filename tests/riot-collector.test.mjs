import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { collectRiotMatches } from '../src/collection/riot-collector.mjs';
import { recoverCollection, saveCollection } from '../src/collection/learning-export.mjs';

const freshDataset = () => ({ schemaVersion: 1, platform: 'kr', routing: 'asia', matches: [], excludedMatchIds: [] });
function rawMatch(id, queue = 1100) {
  return {
    metadata: { match_id: id, participants: ['TEST_ONLY_PLAYER_ID'] },
    info: {
      queue_id: queue, tft_set_number: 19, tft_game_type: 'standard',
      game_version: 'test-only-client-version', game_datetime: Date.UTC(2026, 11, 9),
      endOfGameResult: 'GameComplete',
      participants: Array.from({ length: 8 }, (_, slot) => ({
        placement: slot + 1, puuid: 'TEST_ONLY_PLAYER_ID', riotIdGameName: 'TEST_ONLY_NAME',
        units: [{ character_id: 'TEST_ONLY_UNIT', tier: 1, itemNames: [], items: [] }],
      })),
    },
  };
}
function fakeClient(ids, getMatch = async (id) => rawMatch(id)) {
  return {
    getChallengerLeague: async () => ({ entries: [{ puuid: 'TEST_ONLY_SEED', leaguePoints: 100 }] }),
    getMatchIds: async () => ids,
    getMatch,
  };
}

test('시드 수와 무관하게 수집 시 챌린저 명단에 있는 본인의 상위 보드만 익명 학습 그룹으로 남긴다',async()=>{
  const client=fakeClient(['KR_1','KR_2','KR_3'],async id=>{
    const payload=rawMatch(id);
    payload.info.participants.forEach((p,i)=>{
      p.puuid=`private-${i}`;
      p.units=Array.from({length:7},(_,j)=>({...p.units[0],character_id:`Unit_${i}_${j}`}));
    });
    if (id==='KR_2') payload.info.participants[7].puuid='private-1';
    if (id==='KR_3') payload.info.endOfGameResult='Incomplete';
    return payload;
  });
  client.getChallengerLeague=async()=>({entries:[0,3,4].map(i=>({puuid:`private-${i}`}))});
  const options={client,dataset:freshDataset(),learning:true,maxPlayers:1,now:()=>new Date('2026-12-10')};
  const result=await collectRiotMatches(options);
  assert.equal(result.learningGroups.length,1);
  assert.deepEqual(result.learningGroups[0].rosters.map(r=>r[0]),['Unit_0_0','Unit_3_0']);
  assert.doesNotMatch(JSON.stringify(result.learningGroups),/KR_|puuid|private-|TEST_ONLY_NAME|slot|placement/i);
  assert.doesNotMatch(JSON.stringify(result.dataset),/puuid|private-|TEST_ONLY_NAME/i);
  assert.deepEqual((await collectRiotMatches(options)).learningGroups,[]);
  client.getAccountByRiotId=async()=>({puuid:'private-0'});
  assert.deepEqual((await collectRiotMatches({...options,dataset:freshDataset(),gameName:'test',tagLine:'test'})).learningGroups,[]);
});

test('한 경기의 중복 발견과 재실행이 저장 경기·참가자 표본을 늘리지 않는다', async () => {
  const dataset = freshDataset();
  let requests = 0;
  const client = fakeClient(['KR_1', 'KR_1'], async (id) => { requests++; return rawMatch(id); });
  const first = await collectRiotMatches({ client, dataset });
  const second = await collectRiotMatches({ client, dataset });
  assert.equal(requests, 1);
  assert.equal(first.dataset.matches.length, 1);
  assert.equal(second.report.counters.newMatches, 0);
  assert.equal(second.report.counters.skippedExisting, 1);
  const saved = JSON.stringify(dataset);
  assert.equal(saved.includes('TEST_ONLY_PLAYER_ID'), false);
  assert.equal(saved.includes('TEST_ONLY_NAME'), false);
});

test('학습 자료 게시 중단 전후에 경기와 익명 그룹을 한 번만 복구한다',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'tftgg-recover-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const paths={matches:join(dir,'matches.json'),pending:join(dir,'learning.pending.json'),learning:join(dir,'learning')};
  const client=fakeClient(['KR_1','KR_2'],async id=>{
    const payload=rawMatch(id,id==='KR_1'?1100:1090);
    payload.info.participants.forEach((p,i)=>{
      p.puuid=i?`private-${i}`:'TEST_ONLY_SEED';
      p.units=Array.from({length:7},(_,j)=>({...p.units[0],character_id:`Unit_${i}_${j}`}));
    });
    return payload;
  });
  const collection=await collectRiotMatches({client,dataset:freshDataset(),learning:true,now:()=>new Date('2026-12-10')});
  await writeFile(paths.learning,'not a directory');
  await assert.rejects(saveCollection(paths,freshDataset(),collection));
  const pending=await readFile(paths.pending,'utf8');
  assert.doesNotMatch(pending,/puuid|private-|TEST_ONLY_(NAME|SEED|PLAYER)/i);
  assert.deepEqual(JSON.parse(await readFile(paths.matches,'utf8')),collection.dataset);
  await rm(paths.learning);
  const recover=()=>recoverCollection(paths,{platform:'kr',routing:'asia'});
  assert.deepEqual(await recover(),collection.dataset);
  const [file]=await readdir(paths.learning);
  const exported=await readFile(join(paths.learning,file),'utf8');
  assert.deepEqual(JSON.parse(exported).groups,collection.learningGroups);
  assert.doesNotMatch(exported,/KR_|slot|placement/i);
  // Terminated before renaming the dataset, or after publication but before cleanup.
  await rm(paths.matches);
  for (let i=0;i<2;i++) {
    await writeFile(paths.pending,pending);
    assert.deepEqual(await recover(),collection.dataset);
    assert.deepEqual(await readdir(paths.learning),[file]);
    await assert.rejects(readFile(paths.pending),{code:'ENOENT'});
  }
  await writeFile(paths.pending,pending.replace('Unit_0_0','altered'));
  await assert.rejects(recover,/복구 기록/);
  assert.equal(await readFile(join(paths.learning,file),'utf8'),exported);
});

test('매치 목록에 섞인 다른 큐를 표준 랭크 통계 데이터에 넣지 않는다', async () => {
  const result = await collectRiotMatches({ client: fakeClient(['KR_2'], async (id) => rawMatch(id, 1090)), dataset: freshDataset() });
  assert.equal(result.dataset.matches.length, 0);
  assert.deepEqual(result.dataset.excludedMatchIds, ['KR_2']);
  assert.equal(result.report.counters.excludedOtherQueues, 1);
});

test('같은 라우팅의 다른 서버 경기를 시드의 서버로 잘못 집계하지 않는다', async () => {
  let detailsRequested = false;
  const client = fakeClient(['JP1_1'], async (id) => { detailsRequested = true; return rawMatch(id); });
  const result = await collectRiotMatches({ client, dataset: freshDataset() });
  assert.equal(detailsRequested, false);
  assert.equal(result.dataset.matches.length, 0);
  assert.equal(result.report.counters.excludedOtherPlatforms, 1);
  assert.deepEqual(result.dataset.excludedMatchIds, ['JP1_1']);
});

test('429 이후 추가 요청을 보내지 않고 이미 성공한 경기만 보존한다', async () => {
  let requests = 0;
  const client = fakeClient(['KR_1', 'KR_2', 'KR_3'], async (id) => {
    requests++;
    if (id === 'KR_2') throw Object.assign(new Error('TEST_ONLY_PRIVATE_UPSTREAM_BODY'), { code: 'RATE_LIMIT', status: 429, retryAfterSeconds: 20 });
    return rawMatch(id);
  });
  const result = await collectRiotMatches({ client, dataset: freshDataset() });
  assert.equal(requests, 2);
  assert.equal(result.dataset.matches.length, 1);
  assert.equal(result.report.status, 'partial');
  assert.deepEqual(result.report.stopReason, { code: 'RATE_LIMIT', status: 429, retryAfterSeconds: 20 });
  assert.equal(JSON.stringify(result.report).includes('PRIVATE'), false);
});

test('다른 경기 ID가 반환되면 잘못된 키로 저장하지 않는다', async () => {
  const result = await collectRiotMatches({ client: fakeClient(['KR_1'], async () => rawMatch('KR_9')), dataset: freshDataset() });
  assert.equal(result.dataset.matches.length, 0);
  assert.equal(result.report.stopReason.code, 'DATA_INVALID');
});

test('한 번의 개발용 실행 예산이 전체 덱 지원 범위를 자르지는 않는다', async () => {
  let requests = 0;
  const client = fakeClient(['KR_1', 'KR_2', 'KR_3'], async (id) => { requests++; return rawMatch(id); });
  const result = await collectRiotMatches({ client, dataset: freshDataset(), maxNewMatches: 2 });
  assert.equal(requests, 2);
  assert.equal(result.dataset.matches.length, 2);
  assert.equal(result.report.status, 'finished_batch');
});

test('404 경기를 빈 경기로 저장하지 않고 다음 유효 경기를 계속 수집한다', async () => {
  const client = fakeClient(['KR_1', 'KR_2'], async (id) => {
    if (id === 'KR_1') throw Object.assign(new Error('not returned'), { status: 404 });
    return rawMatch(id);
  });
  const result = await collectRiotMatches({ client, dataset: freshDataset() });
  assert.equal(result.dataset.matches.length, 1);
  assert.equal(result.report.counters.unavailableMatches, 1);
  assert.equal(result.report.stopReason, null);
});

test('Riot ID의 이름만 설정되면 외부 요청 전에 설정 오류를 알린다', async () => {
  let requested = false;
  await assert.rejects(collectRiotMatches({
    client: { getAccountByRiotId: async () => { requested = true; } },
    dataset: freshDataset(), gameName: 'TEST_ONLY_ACCOUNT',
  }), /함께/);
  assert.equal(requested, false);
});
