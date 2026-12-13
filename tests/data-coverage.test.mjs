import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeDecks } from '../src/integrations/opgg-decks.mjs';
import { inspectCatalogResource, fetchRiotCatalog } from '../src/integrations/riot-catalog.mjs';

test('provider가 10개보다 많은 덱을 반환해도 모두 보존하고 전체 커버리지로 표시하지 않는다', () => {
  const data = Array.from({ length: 37 }, (_, index) => ({ name: { ko_KR: `테스트 덱 ${index}` }, units: [] }));
  const result = summarizeDecks({ content: [{ type: 'text', text: JSON.stringify({ data }) }] });
  assert.equal(result.deckCount, 37);
  assert.equal(result.decks.length, 37);
  assert.equal(result.decks.at(-1).name, '테스트 덱 36');
  assert.equal(result.coverage.completeness, 'unverified');
  assert.equal(result.coverage.totalAvailableDecks, null);
});

test('좌표나 팀 코드가 없는 덱을 제거하거나 임의 정보로 채우지 않는다', () => {
  const result = summarizeDecks({ content: [{ type: 'text', text: JSON.stringify({ data: [{ name: { ko_KR: '좌표 없는 테스트 덱' } }] }) }] });
  assert.equal(result.decks.length, 1);
  assert.equal(result.decks[0].hasGuidePositions, false);
  assert.equal(result.decks[0].hasTeamCode, false);
  assert.equal(result.decks[0].set, null);
});

test('상류 도구의 실패를 정상 빈 목록으로 변환하지 않는다', () => {
  assert.throws(() => summarizeDecks({ isError: true, content: [] }), /오류/);
  assert.throws(() => summarizeDecks({ content: [{ type: 'text', text: '{}' }] }), /구조/);
});

test('공급자의 통계 시각을 덱 원본의 최종 갱신 시각으로 단정하지 않는다', () => {
  const timestamp = '2026-12-09T11:29:22.000Z';
  const result = summarizeDecks({ content: [{ type: 'text', text: JSON.stringify({
    data: [], metadata: { gameStatDateTime: timestamp },
  }) }] });
  assert.equal(result.providerGameStatDateTime, timestamp);
  assert.equal(result.sourceUpdatedAt, null);
});

test('기본 카탈로그의 모든 반환 항목을 보존하고 없는 관계 필드를 만들지 않는다', () => {
  const entries = Object.fromEntries(Array.from({ length: 120 }, (_, index) => [`record${index}`, { id: `test-${index}`, name: `테스트 항목 ${index}` }]));
  const result = inspectCatalogResource('champions', { version: 'test-version', data: entries });
  assert.equal(result.entries.length, 120);
  assert.deepEqual(result.fieldsOnEveryEntry, ['id', 'name']);
  assert.equal(result.entries.at(-1).id, 'test-119');
  assert.equal(Object.hasOwn(result.entries[0], 'traits'), false);
});

test('빈 카탈로그나 중복 ID를 전체 목록의 정상 스냅샷으로 승인하지 않는다', () => {
  assert.throws(() => inspectCatalogResource('champions', { data: {} }), /빈 응답/);
  assert.throws(() => inspectCatalogResource('champions', { data: { a: { id: 'same', name: 'A' }, b: { id: 'same', name: 'B' } } }), /중복/);
});

test('카탈로그 버전 누락 시 latest나 다른 세트로 암묵 대체하지 않는다', async () => {
  let calls = 0;
  await assert.rejects(fetchRiotCatalog({ fetchImpl: async () => { calls++; } }), /번들 버전/);
  assert.equal(calls, 0);
});

test('리소스 하나가 실패하면 부분 카탈로그를 전체 결과로 내보내지 않는다', async () => {
  await assert.rejects(fetchRiotCatalog({
    bundleVersion: '16.24.1',
    fetchImpl: async (url) => url.endsWith('tft-trait.json')
      ? { ok: false, status: 503 }
      : { ok: true, json: async () => ({ version: '16.24.1', data: { sample: { id: 'test-only', name: '테스트 항목' } } }) },
  }), /traits.*503/);
});
