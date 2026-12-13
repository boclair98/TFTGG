import test from 'node:test';
import assert from 'node:assert/strict';
import { readSyncOptions, toApiCatalog, postInternal } from '../scripts/sync-api-data.mjs';

test('적재 주소는 loopback HTTP와 HTTPS만 허용하며 명시한 세트·버전을 보존한다', () => {
  const options = readSyncOptions(['--version', '16.24.1', '--set', '19']);
  assert.equal(options.setNumber, 19); assert.equal(options.apiBaseUrl, 'http://127.0.0.1:8080');
  for (const address of ['http://example.com', 'https://token@example.com', 'https://example.com/internal', 'file:///tmp/file']) {
    assert.throws(() => readSyncOptions(['--version', '16.24.1', '--set', '19', '--api', address]));
  }
  assert.throws(() => readSyncOptions(['--version', 'latest', '--set', '19']));
  assert.throws(() => readSyncOptions(['--version', '16.24.1']));
});

test('프록시가 HTML 413을 반환해도 상태를 보존해 작은 배치로 복구할 수 있다', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('<html>Request too large</html>', { status: 413, headers: { 'Content-Type': 'text/html' } });
  try {
    await assert.rejects(() => postInternal({ apiBaseUrl: 'http://127.0.0.1:8080' }, 'matches', {}, 'test-token-only'), error => error.status === 413 && error.code === 'INVALID_RESPONSE');
  } finally { globalThis.fetch = originalFetch; }
});

test('모든 카탈로그 항목을 보존하고 공급되지 않은 게임 규칙을 켜지 않는다', () => {
  const entries = Array.from({ length: 23 }, (_, index) => ({ id: `test-${index}`, name: `테스트 ${index}`, cost: index % 5 + 1, image: { group: 'tft-champion', icon: `${index}.png` } }));
  const source = { bundleVersion: '16.24.1', locale: 'ko_KR', fetchedAt: '2026-12-09T00:00:00Z', resources: { champions: { entries }, items: { entries: [] }, traits: { entries: [] }, augments: { entries: [] } } };
  const actual = toApiCatalog(source, 19);
  assert.equal(actual.champions.length, 23); assert.deepEqual(actual.champions.map(x => x.id), entries.map(x => x.id));
  assert.equal(actual.releaseId, 'tft-set-19-16.24.1-ko_KR');
  assert.deepEqual(actual.capabilities, { synergyRules: false, gamePlannerCodes: false });
  assert.equal(actual.champions[0].imageUrl, 'https://ddragon.leagueoflegends.com/cdn/16.24.1/img/tft-champion/0.png');
});
