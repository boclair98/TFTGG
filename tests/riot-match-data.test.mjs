import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { join, dirname, resolve, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { normalizeTftMatch, assertNormalizedMatch, buildCompositionStatistics } from '../src/collection/riot-match-data.mjs';
import { loadDataset, saveDatasetAtomic, assertDataset } from '../src/collection/riot-dataset.mjs';

// Every match, player, unit and credential-like marker here is synthetic test data.
const options = { platform: 'kr', routing: 'asia', now: new Date('2026-12-09T12:00:00.000Z') };
function fixture(id = 'KR_1') {
  return {
    token: 'synthetic-private-token',
    metadata: { match_id: id, participants: Array.from({ length: 8 }, (_, index) => `synthetic-player-${index}`) },
    info: {
      queue_id: 1100, game_datetime: Date.parse('2026-12-09T11:00:00.000Z'),
      gameCreation: Date.parse('2026-12-09T10:30:00.000Z'),
      game_version: 'synthetic-client-build-a', tft_set_number: 19, tft_game_type: 'standard',
      endOfGameResult: 'GameComplete',
      participants: [
        { puuid: 'synthetic-player-a', riotIdGameName: 'Synthetic Name', riotIdTagline: 'TEST', companion: { name: 'private cosmetic' }, placement: 1,
          units: [{ character_id: 'Test_UnitA', tier: 2, itemNames: ['Test_ItemA'], items: [1], rarity: 7, cell: { x: 1, y: 1 }, token: 'synthetic-unit-token' }] },
        { puuid: 'synthetic-player-b', placement: 5, units: [{ character_id: 'Test_UnitB', tier: 1, itemNames: [], items: [] }] },
        ...[2, 3, 4, 6, 7, 8].map((placement, index) => ({ puuid: `synthetic-player-empty-${index}`, placement, units: [] })),
      ],
    },
  };
}
function normalized(id) { return normalizeTftMatch(fixture(id), options); }
function dataset(matches = []) { return { schemaVersion: 1, platform: 'kr', routing: 'asia', matches, excludedMatchIds: [] }; }
async function temporaryDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), 'tftgg-match-'));
  t.after(async () => {
    const target = resolve(directory);
    if (dirname(target) !== resolve(tmpdir()) || !basename(target).startsWith('tftgg-match-')) {
      throw new Error('테스트 임시 경로가 예상 범위를 벗어났습니다.');
    }
    await rm(target, { recursive: true, force: true });
  });
  return directory;
}

test('정규화는 명시된 경기 데이터만 남기고 계정 식별자·키·추정 좌표·비용을 제거한다', () => {
  const match = normalized('KR_1');
  const output = JSON.stringify(match);
  for (const marker of ['synthetic-player', 'Synthetic Name', 'synthetic-private-token', 'synthetic-unit-token', 'puuid', 'riotId', 'companion', 'rarity', 'cell']) {
    assert.equal(output.includes(marker), false, marker);
  }
  assert.equal(match.participants[0].units[0].characterId, 'Test_UnitA');
  assert.equal(match.participants[0].units[0].starLevel, 2);
  assert.equal(match.playedAt, '2026-12-09T11:00:00.000Z');
  assert.equal(match.gameCreatedAt, '2026-12-09T10:30:00.000Z');
  assert.equal(match.collectedAt, '2026-12-09T12:00:00.000Z');
  assert.equal(match.providerEndOfGameResult, 'GameComplete');
  assert.equal(match.participants.length, 8);
});

test('아이템 필드 미제공을 아이템 없음과 구분하고 없는 비용·별·배치를 추정하지 않는다', () => {
  const payload = fixture();
  delete payload.info.participants[0].units[0].itemNames;
  delete payload.info.gameCreation;
  const match = normalizeTftMatch(payload, options);
  assert.equal(match.participants[0].units[0].itemNames, null);
  assert.deepEqual(match.participants[1].units[0].itemNames, []);
  assert.equal(match.gameCreatedAt, null);
  delete payload.info.participants[1].units[0].tier;
  assert.throws(() => normalizeTftMatch(payload, options), /별 단계/);
});

test('같은 경기 재조회와 수집시각 차이는 표본을 늘리지 않고 실제 본문 충돌은 실패한다', () => {
  const match = normalized('KR_1');
  const fetchedAgain = { ...match, collectedAt: '2026-12-09T13:00:00.000Z' };
  const stats = buildCompositionStatistics([match, fetchedAgain]);
  assert.equal(stats.totalMatches, 1);
  assert.equal(stats.eligibleMatches, 1);
  assert.equal(stats.totalBoards, 2);
  assert.equal(stats.excludedEmptyBoards, 6);
  const changed = structuredClone(match);
  changed.participants[0].units[0].starLevel = 3;
  assert.throws(() => buildCompositionStatistics([match, changed]), /충돌/);
});

test('같은 기물 조합도 세트·클라이언트 버전·게임 유형·지역이 다르면 합치지 않는다', () => {
  const original = normalized('KR_1');
  const variants = [original];
  for (const [index, patch] of [
    { setNumber: 20 }, { gameVersion: 'synthetic-client-build-b' }, { gameType: 'different-standard' }, { platform: 'jp1' }, { routing: 'americas' },
  ].entries()) variants.push({ ...structuredClone(original), ...patch, matchId: `${(patch.platform ?? original.platform).toUpperCase()}_${index + 2}` });
  const stats = buildCompositionStatistics(variants);
  assert.equal(stats.groups.length, 12);
  assert.ok(stats.groups.every((group) => group.sampleBoards === 1));
  assert.equal(stats.coverage.representativePopulation, false);
});

test('같은 챔피언의 여러 인스턴스와 모든 관측 조합을 보존한다', () => {
  const matches = Array.from({ length: 37 }, (_, index) => {
    const payload = fixture(`KR_${index}`);
    payload.info.participants[0].units[0].character_id = `Test_Variant${index}`;
    return normalizeTftMatch(payload, options);
  });
  const duplicateUnit = fixture('KR_100');
  duplicateUnit.info.participants[0].units.push(structuredClone(duplicateUnit.info.participants[0].units[0]));
  matches.push(normalizeTftMatch(duplicateUnit, options));
  const stats = buildCompositionStatistics(matches);
  assert.equal(stats.groups.length, 39);
  assert.ok(stats.groups.some((group) => group.unitIds.join(',') === 'Test_UnitA,Test_UnitA'));
  const common = stats.groups.find((group) => group.unitIds.join(',') === 'Test_UnitB');
  assert.equal(common.sampleBoards, 38);
  assert.equal(common.top4Rate, 0);
  assert.equal(common.averagePlacement, 5);
});

test('타 큐·초 단위 시각·필수 유닛 필드 누락·식별자 추가를 정상 데이터로 받아들이지 않는다', () => {
  const wrongQueue = fixture(); wrongQueue.info.queue_id = 1160;
  assert.throws(() => normalizeTftMatch(wrongQueue, options), /1100/);
  const wrongTimestamp = fixture(); wrongTimestamp.info.game_datetime = 1796800000;
  assert.throws(() => normalizeTftMatch(wrongTimestamp, options), /game_datetime/);
  const malformed = fixture(); delete malformed.info.participants[1].units[0].character_id;
  assert.throws(() => normalizeTftMatch(malformed, options), /유닛 ID/);
  const contaminated = normalized(); contaminated.participants[0].puuid = 'synthetic-private-id';
  assert.throws(() => assertNormalizedMatch(contaminated), /허용되지 않은/);
});

test('불완전한 참가자·슬롯·순위 목록을 정규화와 저장 경계에서 모두 거부한다', async (t) => {
  const incomplete = fixture();
  incomplete.info.participants.pop();
  assert.throws(() => normalizeTftMatch(incomplete, options), /8명/);

  const directory = await temporaryDirectory(t);
  const filePath = join(directory, 'dataset.json');
  const incompleteStored = normalized('KR_1');
  incompleteStored.participants.pop();
  await assert.rejects(saveDatasetAtomic(filePath, dataset([incompleteStored])), /8명/);
  await writeFile(filePath, JSON.stringify(dataset([incompleteStored])), 'utf8');
  await assert.rejects(loadDataset(filePath, options), /8명/);

  const invalidSlot = normalized('KR_2');
  invalidSlot.participants[7].slot = 8;
  assert.throws(() => assertNormalizedMatch(invalidSlot), /슬롯/);
  const duplicatePlacement = fixture('KR_3');
  duplicatePlacement.info.participants[7].placement = 1;
  assert.throws(() => normalizeTftMatch(duplicatePlacement, options), /중복/);
});

test('종료 상태 원문은 보존하되 미확인·중단 경기는 통계에서 제외한다', async (t) => {
  const completed = normalized('KR_1');
  const unknownPayload = fixture('KR_2');
  delete unknownPayload.info.endOfGameResult;
  const unknown = normalizeTftMatch(unknownPayload, options);
  const abortedPayload = fixture('KR_3');
  abortedPayload.info.endOfGameResult = 'Abort_TooFewPlayers';
  const aborted = normalizeTftMatch(abortedPayload, options);
  const unfamiliarPayload = fixture('KR_4');
  unfamiliarPayload.info.endOfGameResult = 'Synthetic_Unrecognized_Result';
  const unfamiliar = normalizeTftMatch(unfamiliarPayload, options);
  assert.equal(unknown.providerEndOfGameResult, null);
  assert.equal(aborted.providerEndOfGameResult, 'Abort_TooFewPlayers');
  assert.equal(unfamiliar.providerEndOfGameResult, 'Synthetic_Unrecognized_Result');

  const directory = await temporaryDirectory(t);
  const filePath = join(directory, 'dataset.json');
  const stored = dataset([completed, unknown, aborted, unfamiliar]);
  await saveDatasetAtomic(filePath, stored);
  const loaded = await loadDataset(filePath, options);
  assert.equal(loaded.matches.length, 4);
  const stats = buildCompositionStatistics(loaded.matches);
  assert.equal(stats.totalMatches, 4);
  assert.equal(stats.eligibleMatches, 1);
  assert.equal(stats.excludedUnverifiedResults, 3);
  assert.equal(stats.totalBoards, 2);
  assert.ok(stats.groups.every((group) => group.sampleBoards === 1));
  assert.equal(stats.coverage.completionResultPolicy, 'GameComplete_only');
});

test('파일 저장과 재조회가 정규화 정보·지역·개인정보 제거를 보존한다', async (t) => {
  const directory = await temporaryDirectory(t);
  const filePath = join(directory, 'dataset.json');
  const initial = await loadDataset(filePath, options);
  assert.deepEqual(initial.matches, []);
  initial.matches.push(normalized('KR_1'));
  await saveDatasetAtomic(filePath, initial);
  const loaded = await loadDataset(filePath, options);
  assert.deepEqual(loaded, initial);
  assert.equal((await readFile(filePath, 'utf8')).includes('synthetic-player'), false);
  await assert.rejects(loadDataset(filePath, { platform: 'jp1', routing: 'asia' }), /다른 지역/);
});

test('잘못된 저장 요청·손상된 기존 JSON은 기존 파일을 덮어쓰지 않는다', async (t) => {
  const directory = await temporaryDirectory(t);
  const filePath = join(directory, 'dataset.json');
  const valid = dataset([normalized('KR_1')]);
  await saveDatasetAtomic(filePath, valid);
  const before = await readFile(filePath, 'utf8');
  const invalid = { ...valid, token: 'synthetic-private-token' };
  await assert.rejects(saveDatasetAtomic(filePath, invalid), /스키마/);
  assert.equal(await readFile(filePath, 'utf8'), before);
  await writeFile(filePath, '{synthetic-corrupt-json', 'utf8');
  await assert.rejects(loadDataset(filePath, options), /JSON/);
  assert.equal(await readFile(filePath, 'utf8'), '{synthetic-corrupt-json');
});

test('저장 데이터셋의 중복 경기·제외 경기 충돌·다른 지역 혼입을 거부한다', () => {
  const match = normalized('KR_1');
  assert.throws(() => assertDataset(dataset([match, match])), /중복/);
  assert.throws(() => assertDataset({ ...dataset([match]), excludedMatchIds: ['KR_1'] }), /충돌/);
  assert.throws(() => assertDataset(dataset([{ ...match, platform: 'jp1', matchId: 'JP1_1' }])), /다른 지역/);
});

test('같은 라우팅이라도 경기 ID 플랫폼이 다르거나 불명확하면 정규화·저장하지 않는다', () => {
  assert.throws(() => normalizeTftMatch(fixture('JP1_1'), options), /플랫폼/);
  assert.throws(() => normalizeTftMatch(fixture('unknown-match-id'), options), /형식/);
  const foreign = { ...normalized('KR_1'), matchId: 'JP1_1' };
  assert.throws(() => assertNormalizedMatch(foreign), /플랫폼/);
  assert.throws(() => assertDataset(dataset([foreign])), /플랫폼/);
  const validJapanese = normalizeTftMatch(fixture('JP1_1'), { ...options, platform: 'jp1' });
  assert.equal(validJapanese.platform, 'jp1');
});
