import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

// These synthetic fixtures verify the serialization boundary. They are never app data.
async function loadTypeScript(relativePath) {
  async function moduleUrl(path, base) {
    const file = new URL(path, base); const source = await readFile(file, 'utf8');
    let compiled = stripTypeScriptTypes(source);
    for (const match of [...compiled.matchAll(/from\s+(['"])(\.\.?\/[^'"]+)\1/g)]) {
      const dependency = /\.[cm]?[jt]s$/.test(match[2]) ? match[2] : `${match[2]}.ts`;
      compiled = compiled.replace(match[0], `from '${await moduleUrl(dependency, file)}'`);
    }
    return `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`;
  }
  return import(await moduleUrl(relativePath, import.meta.url));
}
const model = await loadTypeScript('../model.ts');

function fixture() {
  const catalog = { releaseId: 'test-release', champions: [{ id: 'test-unit' }], items: [{ id: 'test-item' }] };
  const deck = { name: '테스트 덱', notes: '저장 검증용 합성 입력', releaseId: catalog.releaseId, units: [
    { instanceId: 'test-a', characterId: 'test-unit', starLevel: 4, itemIds: Array(16).fill('test-item'), cell: 27 },
    { instanceId: 'test-b', characterId: 'test-unit', starLevel: 1, itemIds: [], cell: null },
  ] };
  return { deck, catalog };
}

test('JSON roundtrip preserves repeated champions, bench, four stars and sixteen items', () => {
  const { deck, catalog } = fixture();
  const result = model.parseDeckJson(model.exportDeckJson(deck), catalog);
  assert.deepEqual(result, deck);
  result.units[0].itemIds.pop();
  assert.equal(deck.units[0].itemIds.length, 16);
});

test('JSON structural parsing permits an older release before matching catalog validation', () => {
  const { deck, catalog } = fixture();
  assert.deepEqual(model.parseDeckJson(model.exportDeckJson(deck)), deck);
  assert.throws(() => model.validateDeck(deck, { ...catalog, releaseId: 'other-release' }), /다른 버전/);
  assert.deepEqual(model.validateDeck(deck, catalog), deck);
});

test('all server bounds fit a self-exported JSON and retain 160-character instance IDs', () => {
  const longId = '장'.repeat(160);
  const catalog = { releaseId: longId, champions: [{ id: longId }], items: [{ id: longId }] };
  const deck = { name: '덱'.repeat(120), notes: '메'.repeat(10000), releaseId: longId,
    units: Array.from({ length: 128 }, (_, index) => ({ instanceId: `${String(index).padStart(3,'0')}${'기'.repeat(157)}`,
      characterId: longId, starLevel: 4, cell: null, itemIds: Array(16).fill(longId) })) };
  const exported = model.exportDeckJson(model.validateDeck(deck, catalog));
  assert.ok(new TextEncoder().encode(exported).length > 1_000_000);
  assert.ok(new TextEncoder().encode(exported).length <= model.MAX_JSON_BYTES);
  assert.deepEqual(model.parseDeckJson(exported, catalog), deck);
});

test('unsafe import rejects duplicate cells, instances, unknown IDs and extra fields', () => {
  const { deck, catalog } = fixture();
  for (const alter of [
    value => { value.units[1].cell = 27; },
    value => { value.units[1].instanceId = 'test-a'; },
    value => { value.units[0].characterId = 'missing'; },
    value => { value.units[0].itemIds = ['missing']; },
    value => { value.units[0].cell = 28; },
    value => { value.units[0].starLevel = 0; },
    value => { value.units[0].itemIds = Array(17).fill('test-item'); },
    value => { value.units[0].surprise = true; },
  ]) {
    const changed = structuredClone(deck); alter(changed);
    assert.throws(() => model.validateDeck(changed, catalog));
  }
  assert.throws(() => model.parseDeckJson('{"format":"TFTGG/1",'), /JSON 문법/);
  assert.throws(() => model.parseDeckJson(' '.repeat(model.MAX_JSON_BYTES + 1)), /2MiB/);
});

test('observed compositions preserve duplicates and never invent observed positions or equipment', () => {
  const composition = { unitIds: ['test-unit', 'test-unit'] };
  const result = model.compositionDeck(composition, 'test-release');
  assert.equal(result.units.length, 2);
  assert.notEqual(result.units[0].instanceId, result.units[1].instanceId);
  assert.ok(result.units.every(unit => unit.cell === null && unit.itemIds.length === 0));
});

test('browser credential remains at its original server when settings change during session creation', async () => {
  const oldWindow = globalThis.window; const oldStorage = globalThis.localStorage; const oldFetch = globalThis.fetch;
  const storage = new Map(); const calls = [];
  globalThis.window = {};
  globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  let releaseSession; const gate = new Promise(resolve => { releaseSession = resolve; });
  globalThis.fetch = async (url, options) => {
    calls.push({ url, headers: options.headers });
    if (url.endsWith('/sessions')) { await gate; return Response.json({ token: 'synthetic-workspace-token' }, { status: 201 }); }
    return Response.json({ items: [] });
  };
  try {
    const adapter = await loadTypeScript('../api.ts');
    await adapter.setApiBaseUrl('https://source-a.example');
    const pending = adapter.api('GET', '/api/v1/decks');
    await new Promise(resolve => setImmediate(resolve));
    await adapter.setApiBaseUrl('https://source-b.example');
    releaseSession(); await pending;
    const credentialRequest = calls.find(call => call.headers.Authorization);
    assert.equal(credentialRequest?.url, 'https://source-a.example/api/v1/decks');
    assert.equal(calls.some(call => call.url.startsWith('https://source-b.example') && call.headers.Authorization), false);
    assert.equal(adapter.validateApiBaseUrl('http://127.0.0.1:8080'), 'http://127.0.0.1:8080');
    for (const invalid of ['http://remote.example', 'https://u:p@host.example', 'https://host.example/path', 'https://host.example?token=x']) assert.throws(() => adapter.validateApiBaseUrl(invalid));
  } finally { globalThis.window = oldWindow; globalThis.localStorage = oldStorage; globalThis.fetch = oldFetch; }
});

test('board movement swaps occupied cells and preserves all stars, items and bench instances', () => {
  const { deck } = fixture();
  deck.units.push({ instanceId: 'test-c', characterId: 'test-unit', starLevel: 3, itemIds: ['test-item'], cell: 0 });
  const moved = model.moveDeckUnit(deck, 'test-a', 0);
  assert.equal(moved.units.find(unit => unit.instanceId === 'test-a').cell, 0);
  assert.equal(moved.units.find(unit => unit.instanceId === 'test-c').cell, 27);
  assert.deepEqual(moved.units.map(({cell, ...unit}) => unit), deck.units.map(({cell, ...unit}) => unit));
  const benchMove = model.moveDeckUnit(moved, 'test-b', 0);
  assert.equal(benchMove.units.find(unit => unit.instanceId === 'test-a').cell, null);
  assert.equal(benchMove.units.find(unit => unit.instanceId === 'test-b').cell, 0);
  assert.equal(deck.units[0].cell, 27);
  assert.throws(() => model.moveDeckUnit(deck, 'test-a', 28));
});

test('mirror is reversible and duplicate retains sixteen items with a new bench instance', () => {
  const { deck } = fixture();
  assert.deepEqual(model.mirrorDeck(model.mirrorDeck(deck)), deck);
  const duplicated = model.duplicateDeckUnit(deck, 'test-a');
  const added = duplicated.units.at(-1);
  assert.equal(added.cell, null); assert.equal(added.starLevel, 4); assert.equal(added.itemIds.length, 16);
  assert.notEqual(added.instanceId, deck.units[0].instanceId);
  added.itemIds.pop(); assert.equal(deck.units[0].itemIds.length, 16);
  assert.throws(() => model.duplicateDeckUnit({ ...deck, units: Array(128).fill(deck.units[0]) }, 'test-a'), /128/);
});

test('unnamed local drafts validate without relaxing server validation', () => {
  const { deck, catalog } = fixture(); deck.name = '';
  assert.deepEqual(model.validateDraftDeck(deck, catalog), deck);
  assert.throws(() => model.validateDeck(deck, catalog));
  assert.throws(() => model.validateDraftDeck({ ...deck, releaseId: '' }));
  assert.equal(model.plainDescription('<mainText>공격력 &amp; 체력</mainText>'), '공격력 & 체력');
});

test('drafts remain scoped to API origin, corruption is visible and clear never touches another origin', async () => {
  const oldWindow = globalThis.window; const oldStorage = globalThis.localStorage;
  const storage = new Map(); globalThis.window = {};
  globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
  try {
    const adapter = await loadTypeScript('../api.ts'); const drafts = await loadTypeScript('../drafts.ts');
    const { deck } = fixture(); deck.name = '';
    await adapter.setApiBaseUrl('https://draft-a.example'); await drafts.saveLocalDraft('https://draft-a.example', deck);
    assert.deepEqual((await drafts.getLocalDraft('https://draft-a.example')).deck, deck);
    await adapter.setApiBaseUrl('https://draft-b.example'); await drafts.saveLocalDraft('https://draft-b.example', { ...deck, name: 'B' });
    await assert.rejects(drafts.clearLocalDraft('https://draft-a.example'), /서버 주소/);
    assert.equal((await drafts.getLocalDraft('https://draft-b.example')).deck.name, 'B');
    storage.set('tftgg.draft:https://draft-b.example', '{invalid');
    await assert.rejects(drafts.getLocalDraft('https://draft-b.example'), /덮어쓰지/);
    assert.equal(storage.get('tftgg.draft:https://draft-b.example'), '{invalid');
    await drafts.clearLocalDraft('https://draft-b.example'); assert.equal(await drafts.getLocalDraft('https://draft-b.example'), null);
    await adapter.setApiBaseUrl('https://draft-a.example'); assert.deepEqual((await drafts.getLocalDraft('https://draft-a.example')).deck, deck);
  } finally { globalThis.window = oldWindow; globalThis.localStorage = oldStorage; }
});

test('a pending native draft save completes before a later clear', async () => {
  const oldWindow = globalThis.window; const calls = [];
  let release; const gate = new Promise(resolve => { release = resolve; });
  globalThis.window = { tftgg: {
    getSettings: async () => ({ apiBaseUrl: 'https://native-draft.example' }),
    saveDraft: async () => { calls.push('save-start'); await gate; calls.push('save-end'); return { savedAt: new Date().toISOString(), persisted: true }; },
    clearDraft: async () => { calls.push('clear'); },
  } };
  try {
    const drafts = await loadTypeScript('../drafts.ts'); const { deck } = fixture();
    const saving = drafts.saveLocalDraft('https://native-draft.example', deck);
    await new Promise(resolve => setImmediate(resolve));
    const clearing = drafts.clearLocalDraft('https://native-draft.example');
    await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(calls, ['save-start']);
    release(); await Promise.all([saving, clearing]); assert.deepEqual(calls, ['save-start', 'save-end', 'clear']);
  } finally { release(); globalThis.window = oldWindow; }
});

test('fill empty cells preserves occupied positions and all excess bench instances', () => {
  const { deck } = fixture();
  const placed = model.fillEmptyCells(deck);
  assert.equal(placed.placed, 1); assert.equal(placed.deck.units[0].cell, 27); assert.equal(placed.deck.units[1].cell, 0);
  const allBench = { ...deck, units: Array.from({ length: 128 }, (_, index) => ({ ...deck.units[0], instanceId: `fill-${index}`, itemIds: [...deck.units[0].itemIds], cell: null })) };
  const result = model.fillEmptyCells(allBench);
  assert.equal(result.placed, 28); assert.equal(result.remaining, 100);
  assert.deepEqual(result.deck.units.slice(0, 28).map(unit => unit.cell), Array.from({ length: 28 }, (_, index) => index));
  assert.deepEqual(result.deck.units.map(({cell, ...unit}) => unit), allBench.units.map(({cell, ...unit}) => unit));
  assert.ok(allBench.units.every(unit => unit.cell === null));
});

test('origin-scoped browser requests reject changed settings before workspace credentials or HTTP', async () => {
  const oldWindow = globalThis.window; const oldStorage = globalThis.localStorage; const oldFetch = globalThis.fetch;
  const storage = new Map(); const calls = [];
  globalThis.window = {}; globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  globalThis.fetch = async (url, options) => { calls.push({url, options}); return Response.json({}); };
  try {
    const adapter = await loadTypeScript('../api.ts');
    await adapter.setApiBaseUrl('https://clone-b.example');
    await assert.rejects(adapter.api('POST', '/api/v1/decks', fixture().deck, 'https://clone-a.example'), error => error.status === 409 && error.code === 'API_ORIGIN_CHANGED');
    assert.equal(calls.length, 0);
  } finally { globalThis.window = oldWindow; globalThis.localStorage = oldStorage; globalThis.fetch = oldFetch; }
});
