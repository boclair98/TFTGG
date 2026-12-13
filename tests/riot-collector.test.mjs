import test from 'node:test';
import assert from 'node:assert/strict';
import { collectRiotMatches } from '../src/collection/riot-collector.mjs';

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
