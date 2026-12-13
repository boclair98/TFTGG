import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatchBatches, ingestMatchBatches } from '../src/collection/api-ingest.mjs';

const match = id => ({
  matchId: `KR_${id}`, platform: 'kr', routing: 'asia', queueId: 1100, setNumber: 19,
  gameVersion: 'test-only', gameType: 'standard', playedAt: '2026-12-09T00:00:00.000Z',
  gameCreatedAt: '2026-12-08T23:30:00.000Z', collectedAt: '2026-12-09T00:00:00.000Z', providerEndOfGameResult: 'GameComplete',
  participants: Array.from({ length: 8 }, (_, slot) => ({ slot, placement: slot + 1, units: [{ characterId: 'test-unit', starLevel: 1, itemNames: [], itemIds: [] }] })),
});
const dataset = count => ({ schemaVersion: 1, platform: 'kr', routing: 'asia', matches: Array.from({ length: count }, (_, i) => match(i + 1)), excludedMatchIds: [] });

test('누적 1001개 경기도 서버 개수·바이트 한도 이내로 나누어 전부 전달한다', async () => {
  const data = dataset(1001);
  const batches = createMatchBatches(data);
  assert.equal(batches.length, 11);
  assert.equal(batches.flatMap(b => b.matches).length, 1001);
  for (const batch of batches) { assert.ok(batch.matches.length <= 100); assert.ok(Buffer.byteLength(JSON.stringify(batch)) <= 2 * 1024 * 1024); }
  let sent = 0;
  const result = await ingestMatchBatches(data, { send: async batch => { sent += batch.matches.length; return { inserted: batch.matches.length, duplicates: 0, boards: sent * 8, groups: sent }; } });
  assert.equal(sent, 1001); assert.equal(result.inserted, 1001);
});

test('한 충돌 경기는 격리하고 다른 신규 경기는 적재하며 같은 충돌은 재전송하지 않는다', async () => {
  const quarantined = [], stored = new Set();
  const send = async batch => {
    if (batch.matches.some(m => m.matchId === 'KR_2')) throw Object.assign(new Error('test conflict'), { status: 409, code: 'SNAPSHOT_CONFLICT' });
    let inserted = 0, duplicates = 0;
    for (const m of batch.matches) { if (stored.has(m.matchId)) duplicates++; else { stored.add(m.matchId); inserted++; } }
    return { inserted, duplicates, boards: stored.size * 8, groups: stored.size };
  };
  const first = await ingestMatchBatches(dataset(4), { send, onConflict: async value => quarantined.push(value) });
  assert.equal(first.quarantined, 1); assert.equal(first.inserted, 3); assert.equal(quarantined.length, 1);
  const again = await ingestMatchBatches(dataset(5), { send, quarantined });
  assert.equal(again.skippedQuarantined, 1); assert.equal(again.inserted, 1); assert.equal(again.duplicates, 3);
});

test('서버 요청 한도는 배치를 줄여 복구하고 인증 실패는 임의로 무시하지 않는다', async () => {
  const result = await ingestMatchBatches(dataset(5), { send: async batch => {
    if (batch.matches.length > 2) throw Object.assign(new Error('test size'), { status: 413 });
    return { inserted: batch.matches.length, duplicates: 0, boards: 8, groups: 1 };
  } });
  assert.equal(result.inserted, 5);
  await assert.rejects(() => ingestMatchBatches(dataset(1), { send: async () => { throw Object.assign(new Error('test auth'), { status: 401 }); } }), /test auth/);
});

test('일시적인 락 충돌 409는 영구 격리하지 않고 다음 실행에서 복구한다', async () => {
  const quarantined = [];
  await assert.rejects(() => ingestMatchBatches(dataset(1), {
    send: async () => { throw Object.assign(new Error('test lock busy'), { status: 409, code: 'CONFLICT' }); },
    onConflict: async value => quarantined.push(value),
  }), /test lock busy/);
  assert.equal(quarantined.length, 0);
  let calls = 0;
  const recovered = await ingestMatchBatches(dataset(1), { quarantined, send: async batch => {
    calls++; return { inserted: batch.matches.length, duplicates: 0, boards: 8, groups: 1 };
  } });
  assert.equal(calls, 1); assert.equal(recovered.inserted, 1); assert.equal(recovered.skippedQuarantined, 0);
});

test('2MiB 목표보다 큰 단일 경기는 8MiB 한도까지 독립 배치로 보존한다', () => {
  const data = dataset(3);
  data.matches[1].participants[0].units[0].itemNames = ['x'.repeat(3 * 1024 * 1024)];
  const batches = createMatchBatches(data);
  assert.equal(batches.length, 3);
  assert.equal(batches[1].matches[0].matchId, 'KR_2');
  assert.equal(batches.flatMap(b => b.matches).length, 3);
  assert.ok(Buffer.byteLength(JSON.stringify(batches[1])) < 8 * 1024 * 1024);
});
