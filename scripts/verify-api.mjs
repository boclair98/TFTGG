import assert from 'node:assert/strict';

const base = 'http://127.0.0.1:8080';
async function request(method, route, body, token) {
  const response = await fetch(base + route, {
    method, redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = response.status === 204 ? null : await response.json();
  return { status: response.status, data };
}

const checks = [];
let token;
let deckId;
try {
  const health = await request('GET', '/api/health');
  assert.equal(health.status, 200); assert.equal(health.data.database, 'UP'); assert.equal(health.data.catalogReady, true);
  const catalog = await request('GET', '/api/v1/catalog');
  assert.equal(catalog.status, 200); assert.ok(catalog.data.champions.length > 0);
  const release = await request('GET', `/api/v1/catalog/${catalog.data.releaseId}`);
  assert.equal(release.status, 200); assert.equal(release.data.releaseId, catalog.data.releaseId);
  checks.push('실제 DB health와 적재 카탈로그 조회');

  const session = await request('POST', '/api/v1/sessions', {});
  assert.ok([200, 201].includes(session.status)); assert.equal(typeof session.data.token, 'string');
  token = session.data.token;
  const other = await request('POST', '/api/v1/sessions', {});
  assert.notEqual(other.data.token, token);
  const c = catalog.data;
  const first = c.champions[0].id;
  const deck = {
    name: '연결 검증용 덱', notes: '실제 PostgreSQL 저장·재조회 검증', releaseId: c.releaseId,
    units: [
      { instanceId: 'verify-first', characterId: first, starLevel: 2, itemIds: c.items.length ? [c.items[0].id] : [], cell: 0 },
      { instanceId: 'verify-duplicate', characterId: first, starLevel: 1, itemIds: [], cell: 7 },
      { instanceId: 'verify-bench', characterId: c.champions.at(-1).id, starLevel: 1, itemIds: [], cell: null },
    ],
  };
  const created = await request('POST', '/api/v1/decks', deck, token);
  assert.equal(created.status, 201); deckId = created.data.id;
  const read = await request('GET', `/api/v1/decks/${deckId}`, undefined, token);
  assert.equal(read.status, 200); assert.deepEqual(read.data.units, deck.units);
  assert.equal((await request('GET', `/api/v1/decks/${deckId}`, undefined, other.data.token)).status, 404);
  assert.equal((await request('GET', '/api/v1/decks')).status, 401);
  checks.push('세션 분리·중복 기물·별·장비·배치·준비 영역 저장/재조회');

  const invalidCells = structuredClone(deck); invalidCells.units[1].cell = 0;
  assert.equal((await request('POST', '/api/v1/decks', invalidCells, token)).status, 400);
  assert.equal((await request('POST', '/api/v1/decks', { ...deck, unexpected: 'denied' }, token)).status, 400);
  const invalidReference = structuredClone(deck); invalidReference.units[0].characterId = 'unknown-catalog-entry';
  assert.equal((await request('POST', '/api/v1/decks', invalidReference, token)).status, 400);
  checks.push('중복 셀·알 수 없는 필드·카탈로그 외 ID 거부');

  const revision = read.data.revision;
  const writes = await Promise.all(['A', 'B'].map(suffix => request('PUT', `/api/v1/decks/${deckId}`, { ...deck, name: `동시 수정 ${suffix}`, revision }, token)));
  assert.deepEqual(writes.map(x => x.status).sort(), [200, 409]);
  const winner = writes.find(x => x.status === 200).data;
  const current = await request('GET', `/api/v1/decks/${deckId}`, undefined, token);
  assert.equal(current.data.name, winner.name); assert.equal(current.data.revision, winner.revision);
  checks.push('실제 PostgreSQL 동시 갱신: 1건 성공·1건 충돌');

  const shared = await request('POST', `/api/v1/decks/${deckId}/share`, {}, token);
  assert.ok([200, 201].includes(shared.status)); assert.equal(typeof shared.data.shareCode, 'string');
  const snapshot = await request('GET', `/api/v1/shared-decks/${shared.data.shareId}`);
  assert.equal(snapshot.status, 200); assert.equal(snapshot.data.name, winner.name);
  assert.equal(JSON.stringify(shared.data).includes(token), false);
  const changed = await request('PUT', `/api/v1/decks/${deckId}`, { ...deck, name: '공유 이후 수정', revision: current.data.revision }, token);
  assert.equal(changed.status, 200);
  const snapshotAgain = await request('GET', `/api/v1/shared-decks/${shared.data.shareId}`);
  assert.equal(snapshotAgain.data.name, snapshot.data.name);
  checks.push('공유 읽기·토큰 비노출·공유 스냅샷 불변');

  const compositions = await request('GET', '/api/v1/compositions?page=0&size=1');
  assert.equal(compositions.status, 200); assert.equal(compositions.data.coverage.completeness, 'unverified');
  assert.equal(compositions.data.coverage.representativePopulation, false);
  if (compositions.data.totalElements > 1) {
    const next = await request('GET', '/api/v1/compositions?page=1&size=1');
    assert.notEqual(next.data.items[0].id, compositions.data.items[0].id);
    assert.equal(next.data.totalElements, compositions.data.totalElements);
  }
  assert.equal(JSON.stringify(compositions.data).includes('matchId'), false);
  assert.equal(JSON.stringify(compositions.data).includes('puuid'), false);
  checks.push('관측 조합 전체 페이지·표본 범위·원본 식별자 비노출');

  const denied = await request('POST', '/api/internal/matches', {});
  assert.ok([401, 403].includes(denied.status));
  for (const route of ['/api/%69nternal/catalog', '/api;v=1/internal/catalog']) {
    const deniedAlternate = await request('POST', route, {});
    assert.ok([400, 401, 403, 404].includes(deniedAlternate.status));
  }
  assert.equal((await request('DELETE', `/api/v1/decks/${deckId}/shares`, undefined, other.data.token)).status, 404);
  assert.equal((await request('DELETE', `/api/v1/decks/${deckId}/shares`, undefined, token)).status, 204);
  assert.equal((await request('GET', `/api/v1/shared-decks/${shared.data.shareId}`)).status, 404);
  const finalShare = await request('POST', `/api/v1/decks/${deckId}/share`, {}, token);
  assert.ok([200, 201].includes(finalShare.status));
  const deleted = await request('DELETE', `/api/v1/decks/${deckId}`, undefined, token);
  assert.equal(deleted.status, 204); deckId = null;
  assert.equal((await request('GET', `/api/v1/shared-decks/${finalShare.data.shareId}`)).status, 404);
  checks.push('내부 적재/변형 경로 비인증 거부·공유 회수·원본 삭제 시 공유 종료');
  console.log(JSON.stringify({ status: 'passed', environment: 'local PostgreSQL + live API', checks }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ status: 'failed', completedChecks: checks, message: error.message }));
  process.exitCode = 1;
} finally {
  if (deckId && token) await request('DELETE', `/api/v1/decks/${deckId}`, undefined, token).catch(() => {});
}
