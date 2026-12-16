'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { ClientStatusMonitor } = require('../client-status.cjs');
const { createAutoGuideWatcher, sanitizePlannerCode } = require('../auto-guide.cjs');
const { EncryptedDraftStore } = require('../draft-store.cjs');
const { EncryptedTokenStore, SettingsStore } = require('../storage.cjs');
const { DesktopApiClient } = require('../api-client.cjs');
const { validateDraftScope, validateApiRequest } = require('../bridge-policy.cjs');
const A = 'https://a.example.test'; const B = 'https://b.example.test';
const draft = () => ({ name: '', notes: '미저장 나의 편집', releaseId: 'release-test', units: [{ instanceId: 'a', characterId: 'test-champion', starLevel: 4, itemIds: ['test-item'], cell: 27 }] });
async function directory(t) {
  const value = await fs.mkdtemp(path.join(os.tmpdir(), 'tftgg-companion-'));
  t.after(async () => { assert(path.resolve(value).startsWith(path.resolve(os.tmpdir()) + path.sep)); assert(path.basename(value).startsWith('tftgg-companion-')); await fs.rm(value, { recursive: true, force: true }); });
  return value;
}
function encryption() {
  const key = crypto.randomBytes(32);
  return {
    isAsyncEncryptionAvailable: async () => true,
    async encryptStringAsync(text) { const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv('aes-256-gcm', key, iv); const bytes = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), bytes]); },
    async decryptStringAsync(bytes) { const decipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12)); decipher.setAuthTag(bytes.subarray(12, 28)); return { result: Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'), shouldReEncrypt: false }; },
  };
}
test('disabled and unsupported detection never inspect processes; a process is never proof of TFT or inventory', async () => {
  let probes = 0; const probe = async () => { probes++; return ['LeagueClientUx', 'League of Legends']; };
  const monitor = new ClientStatusMonitor({ platform: 'win32', probe });
  assert.equal((await monitor.get(false)).state, 'disabled'); assert.equal(probes, 0);
  const active = await monitor.get(true); assert.equal(active.state, 'game_running'); assert.equal(active.tftConfirmed, false); assert.equal(active.liveDataAvailable, false);
  const unsupported = new ClientStatusMonitor({ platform: 'darwin', probe }); assert.equal((await unsupported.get(true)).state, 'unsupported'); assert.equal(probes, 1);
});
test('detection coalesces concurrent requests, refreshes a bounded cache and reports probe failure honestly', async () => {
  let probes = 0; let now = 0;
  const monitor = new ClientStatusMonitor({ platform: 'win32', clock: () => now, probe: async () => { probes++; return probes === 1 ? ['LeagueClient'] : []; } });
  const values = await Promise.all([monitor.get(true), monitor.get(true), monitor.get(true)]);
  assert(values.every(value => value.state === 'client_running')); assert.equal(probes, 1);
  await monitor.get(true); assert.equal(probes, 1);
  now = 13000; assert.equal((await monitor.get(true)).state, 'not_detected'); assert.equal(probes, 2);
  const failed = new ClientStatusMonitor({ platform: 'win32', probe: async () => { throw new Error('denied'); } }); assert.equal((await failed.get(true)).state, 'unknown');
});
test('turning detection off invalidates an outstanding process result', async () => {
  let resolve; const monitor = new ClientStatusMonitor({ platform: 'win32', probe: () => new Promise(done => { resolve = done; }) });
  const pending = monitor.get(true); await monitor.get(false); resolve(['League of Legends']);
  assert.equal((await pending).state, 'disabled');
});
test('reopening practice ignores cached permission and any pre-focus probe still in flight', async () => {
  let images = [], resume;
  const monitor = new ClientStatusMonitor({ platform: 'win32', clock: () => 100,
    probe: () => images ?? new Promise(resolve => { resume = resolve; }) });
  assert.equal((await monitor.get(true)).state,'not_detected');
  images = ['TFTClient'];
  assert.equal((await monitor.get(true,{ fresh:true })).state,'tft_client_running');
  images = null;
  const old = monitor.get(true,{ fresh:true });
  images = ['League of Legends'];
  const refocused = monitor.get(true,{ fresh:true });
  resume([]);
  assert.equal((await old).state,'disabled');
  assert.equal((await refocused).state,'game_running');
  assert.equal((await monitor.get(true)).state,'game_running');
});
test('practice detection distinguishes exact Windows game images from launcher and client names', async () => {
  const otherImages = ['RiotClientServices.exe', 'LeagueClient.exe', 'LeagueClientUx.exe', 'TFTClient-test.exe', 'League of Legends backup.exe'];
  const cases = [
    { images: [], state: 'not_detected', tft: false, league: false },
    { images: ['League of Legends.exe'], state: 'game_running', tft: false, league: true },
    { images: ['tFtClient.exe'], state: 'tft_client_running', tft: true, league: false },
    { images: ['TFTClient-Win64-Shipping.exe', 'LEAGUE OF LEGENDS.EXE'], state: 'tft_client_running', tft: true, league: true },
  ];
  for (const { images, state, tft, league } of cases) {
    const calls = [];
    const monitor = new ClientStatusMonitor({ platform: 'win32', includeLeagueGame: true, runTasklist: async (executable, args) => {
      assert.equal(path.basename(executable), 'tasklist.exe');
      calls.push(args);
      return { stdout: [...otherImages, ...images].map(image => `"${image}","1","Console","1","1 K"`).join('\r\n') };
    } });
    const value = await monitor.get(true);
    assert.deepEqual(calls, [
      ['/FI', 'IMAGENAME eq TFTClient*', '/FO', 'CSV', '/NH'],
      ['/FI', 'IMAGENAME eq League of Legends.exe', '/FO', 'CSV', '/NH'],
    ]);
    assert.equal(value.state, state);
    assert.equal(value.tftClientDetected, tft);
    assert.equal(value.gameProcessDetected, league);
    assert.equal(value.clientDetected, false);
    assert.equal(value.tftConfirmed, false);
    assert.equal(value.liveDataAvailable, false);
  }
});
test('practice probe failure leaves the separate opt-in detection unchanged', async () => {
  const filters = [];
  const runTasklist = async (_executable, args) => {
    filters.push(args[1]);
    if (args[1] === 'IMAGENAME eq League of Legends.exe') throw new Error('tasklist timed out');
    return { stdout: '"TFTClient.exe","1","Console","1","1 K"' };
  };
  const optIn = new ClientStatusMonitor({ platform: 'win32', runTasklist });
  const practice = new ClientStatusMonitor({ platform: 'win32', includeLeagueGame: true, runTasklist });
  assert.equal((await optIn.get(false)).state, 'disabled');
  assert.deepEqual(filters, []);
  const failed = await practice.get(true);
  assert.equal(failed.state, 'unknown');
  assert.equal(failed.tftClientDetected, false);
  assert.equal((await optIn.get(true)).state, 'tft_client_running');
  assert.deepEqual(filters, ['IMAGENAME eq TFTClient*', 'IMAGENAME eq League of Legends.exe', 'IMAGENAME eq TFTClient*']);
});
test('drafts encrypt at rest, keep empty titles and all unit details, and isolate API origins across restart', async t => {
  const location = await directory(t); const secure = encryption(); const store = new EncryptedDraftStore(location, secure, async () => true);
  assert.equal((await store.save(A, { deck: draft() })).persisted, true);
  const files = await fs.readdir(path.join(location, 'drafts')); const text = await fs.readFile(path.join(location, 'drafts', files[0]), 'utf8'); assert(!text.includes('미저장')); assert(!text.includes('test-champion'));
  await store.save(B, { deck: { ...draft(), name: '서버 B 덱' } });
  const restored = new EncryptedDraftStore(location, secure, async () => true);
  assert.deepEqual((await restored.load(A)).deck, draft()); assert.equal((await restored.load(B)).deck.name, '서버 B 덱');
  await restored.clear(A); assert.equal(await restored.load(A), null); assert.equal((await restored.load(B)).deck.name, '서버 B 덱');
});
test('draft operations preserve ordering and unavailable encryption never writes plaintext', async t => {
  const location = await directory(t); const secure = encryption(); const store = new EncryptedDraftStore(location, secure, async () => false);
  assert.equal((await store.save(A, { deck: draft() })).persisted, false); assert.deepEqual((await store.load(A)).deck, draft()); assert.deepEqual(await fs.readdir(location), []);
  const restarted = new EncryptedDraftStore(location, secure, async () => false); assert.equal(await restarted.load(A), null);
  await Promise.all([store.save(A, { deck: draft() }), store.clear(A)]); assert.equal(await store.load(A), null);
  assert.throws(() => store.save(A, { deck: { ...draft(), units: [...draft().units, ...draft().units] } }));
});
test('late draft save/read/clear cannot cross a changed API origin and private insights cannot expand bridge access', () => {
  for (const body of [{ apiBaseUrl: A }, { apiBaseUrl: A, deck: draft() }]) assert.throws(() => validateDraftScope(body, B, Boolean(body.deck)));
  assert.equal(validateDraftScope({ apiBaseUrl: A, deck: draft() }, A, true), A);
  assert.throws(() => validateDraftScope({}, A)); assert.throws(() => validateDraftScope({ apiBaseUrl: A, file: '/anything' }, A));
  assert.equal(validateApiRequest({ method: 'GET', path: '/api/v1/compositions/test/insights' }).authenticated, false);
  assert.equal(validateApiRequest({ method: 'GET', path: '/api/v1/decks?search=test' }).authenticated, true);
  for (const query of ['sort=evil', 'minSamples=0', 'minSamples=9223372036854775808', 'sort=sample&sort=top4']) assert.throws(() => validateApiRequest({ method: 'GET', path: `/api/v1/compositions?${query}` }));
});
test('origin-specific credentials preserve A then B then A across restart; legacy v1 is migrated without deleting it', async t => {
  const location = await directory(t); const secure = encryption(); const store = new EncryptedTokenStore(location, secure);
  await store.save(A, 'test-A-credential-0000000000'); await store.save(B, 'test-B-credential-0000000000');
  const restored = new EncryptedTokenStore(location, secure); assert.equal(await restored.load(A), 'test-A-credential-0000000000'); assert.equal(await restored.load(B), 'test-B-credential-0000000000');
  const legacyLocation = await directory(t); const ciphertext = await secure.encryptStringAsync('legacy-credential-0000000000');
  const legacy = path.join(legacyLocation, 'workspace-token.enc.json'); await fs.writeFile(legacy, JSON.stringify({ version: 1, apiBaseUrl: A, ciphertext: ciphertext.toString('base64') }));
  const migrating = new EncryptedTokenStore(legacyLocation, secure); assert.equal(await migrating.load(A), 'legacy-credential-0000000000'); assert.equal((await fs.stat(legacy)).isFile(), true); assert.equal((await fs.readdir(path.join(legacyLocation, 'workspace-tokens'))).length, 1);
});
test('process detection opt-in persists across restart and changing server address preserves the chosen preference', async t => {
  const location = await directory(t); const store = new SettingsStore(location); await store.load();
  await Promise.all([store.set({ apiBaseUrl: A, clientDetectionEnabled: true }), store.set({ apiBaseUrl: B })]);
  assert.equal(store.get().clientDetectionEnabled, true);
  assert.deepEqual(await new SettingsStore(location).load(), { apiBaseUrl: B, clientDetectionEnabled: true });
  await Promise.all([store.set({ apiBaseUrl: A }), store.set({ clientDetectionEnabled: false })]);
  assert.deepEqual(store.get(), { apiBaseUrl: A, clientDetectionEnabled: false });
});

test('installed startup enables detection on a fresh profile and honors a stored off choice', async t => {
  const location = await directory(t);
  const installed = () => new SettingsStore(location, { defaultClientDetectionEnabled: true });
  assert.equal((await new SettingsStore(location).load()).clientDetectionEnabled, false);
  assert.equal((await installed().load()).clientDetectionEnabled, true);
  await fs.writeFile(path.join(location, 'settings.json'), JSON.stringify({ apiBaseUrl: B }));
  const store = installed();
  assert.deepEqual(await store.load(), { apiBaseUrl: B, clientDetectionEnabled: true });
  await store.set({ clientDetectionEnabled: false });
  assert.deepEqual(await installed().load(), { apiBaseUrl: B, clientDetectionEnabled: false });
  await fs.writeFile(path.join(location, 'settings.json'), JSON.stringify({ apiBaseUrl: 'invalid', clientDetectionEnabled: false }));
  assert.equal((await installed().load()).clientDetectionEnabled, false);
});
test('preload forwards draft scope and invokes practice detection on its own channel', async () => {
  const calls = []; let bridge;
  const source = await fs.readFile(path.join(__dirname, '../preload.cjs'), 'utf8');
  vm.runInNewContext(source, { require: name => { assert.equal(name, 'electron'); return { contextBridge: { exposeInMainWorld: (_name, api) => { bridge = api; } }, ipcRenderer: { invoke: (...args) => { calls.push(args); } } }; } });
  const scope = { apiBaseUrl: A }; const input = { apiBaseUrl: A, deck: draft() };
  bridge.getDraft(scope); bridge.clearDraft(scope); bridge.saveDraft(input);
  bridge.getClientStatus(); bridge.getPracticeStatus(); bridge.getGuideCatalog();
  assert.deepEqual(calls, [['tftgg:get-draft', scope], ['tftgg:clear-draft', scope], ['tftgg:save-draft', input],
    ['tftgg:get-client-status'], ['tftgg:get-practice-status'], ['tftgg:get-guide-catalog']]);
  bridge.getPracticeStatus(true);
  assert.deepEqual(calls.at(-1),['tftgg:get-practice-status',true]);
});
test('a damaged encrypted draft is preserved and cannot be overwritten until explicit discard', async t => {
  const location = await directory(t); const secure = encryption();
  const store = new EncryptedDraftStore(location, secure, async () => true); await store.save(A, { deck: draft() });
  const filename = path.join(location, 'drafts', (await fs.readdir(path.join(location, 'drafts')))[0]);
  await fs.writeFile(filename, 'damaged-file');
  const restored = new EncryptedDraftStore(location, secure, async () => true);
  await assert.rejects(restored.load(A), /초안을 읽지/);
  await assert.rejects(restored.save(A, { deck: draft() }), /자동 보관을 멈췄/);
  assert.equal(await fs.readFile(filename, 'utf8'), 'damaged-file');
  await restored.clear(A); assert.equal((await restored.save(A, { deck: draft() })).persisted, true);
});

test('damaged credentials fail closed without creating a replacement workspace', async t => {
  const location = await directory(t); const secure = encryption(); const store = new EncryptedTokenStore(location, secure);
  await store.save(A, 'baseline-credential-0000000000');
  const filename = path.join(location, 'workspace-tokens', (await fs.readdir(path.join(location, 'workspace-tokens')))[0]);
  await fs.writeFile(filename, 'damaged-credential');
  let calls = 0;
  const client = new DesktopApiClient({ getApiBaseUrl: () => A, tokenStore: store, fetchImpl: async () => { calls++; throw new Error('unexpected wire request'); } });
  const result = await client.request({ method: 'GET', path: '/api/v1/decks' });
  assert.equal(result.data.code, 'WORKSPACE_CREDENTIAL_UNAVAILABLE');
  assert.equal(calls, 0);
  assert.equal(await fs.readFile(filename, 'utf8'), 'damaged-credential');
});

test('a scoped request rejects a changed origin without obtaining a credential or calling the server', async () => {
  let contacted = false;
  const fail = async () => { contacted = true; throw new Error('must not call another server'); };
  const client = new DesktopApiClient({ getApiBaseUrl: () => B, tokenStore: { load: fail, save: fail }, fetchImpl: fail });
  const result = await client.request({ method: 'POST', path: '/api/v1/decks', body: draft(), expectedApiBaseUrl: A });
  assert.equal(result.status, 409);
  assert.equal(result.data.code, 'WORKSPACE_SCOPE_CHANGED');
  assert.equal(contacted, false);
});

test('only standalone TFT process names can arm the pinned guide', async () => {
  for (const name of ['TFTClient', 'tftclient-win64-shipping']) {
    const monitor = new ClientStatusMonitor({ platform: 'win32', probe: async () => [name, 'LeagueClient'] });
    const value = await monitor.get(true);
    assert.equal(value.state, 'tft_client_running'); assert.equal(value.tftClientDetected, true);
    assert.equal(value.liveDataAvailable, false); assert.equal(value.tftConfirmed, false);
  }
  const leagueGame = new ClientStatusMonitor({ platform: 'win32', probe: async () => ['League of Legends'] });
  assert.equal((await leagueGame.get(true)).tftClientDetected, false);
});

test('start guide waits for a real observed transition and keeps the chosen snapshot fixed', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const statuses = ['tft_client_running', 'tft_client_running', 'unknown', 'not_detected', 'tft_client_running',
    'not_detected', 'client_running', 'tft_client_running', 'unknown', 'tft_client_running'];
  const opened = [];
  const snapshot = { deck: { ...draft(), name: '미리 지정한 공략' }, plannerCode: 'TestCode1' };
  const watcher = createAutoGuideWatcher({
    getStatus: async () => { const state = statuses.shift(); return { state, tftClientDetected: state === 'tft_client_running' }; },
    showGuide: async value => { opened.push(value); },
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  watcher.setTarget(snapshot);
  await settle();
  for (let i = 0; i < 6; i++) { t.mock.timers.tick(5000); await settle(); }
  assert.equal(opened.length, 0, 'already running and a single missing process sample never open a window');
  for (let i = 0; i < 3; i++) { t.mock.timers.tick(5000); await settle(); }
  assert.deepEqual(opened, [snapshot]);
  watcher.setTarget(null);
  t.mock.timers.tick(20000);
  assert.equal(opened.length, 1);
});

test('installed startup opens an already running TFT client once and retries only a failed first open', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let state = 'tft_client_running';
  let attempts = 0;
  const opened = [];
  const snapshot = require('../starter-guide.json');
  const watcher = createAutoGuideWatcher({
    getStatus: async () => ({ state, tftClientDetected: state === 'tft_client_running' }),
    showGuide: async guide => {
      if (++attempts === 1) throw new Error('transient window load failure');
      opened.push(guide);
    },
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const tick = async () => { t.mock.timers.tick(5000); await settle(); };
  watcher.setTarget(snapshot, { showOnInitialDetection: true });
  await settle();
  assert.equal(attempts, 1);
  await tick();
  await tick();
  assert.deepEqual(opened, [snapshot]);
  state = 'not_detected';
  await tick();
  await tick();
  state = 'tft_client_running';
  await tick();
  assert.deepEqual(opened, [snapshot, snapshot]);
  watcher.setTarget(null);
});

test('pinned guide keeps code separate from drafts and round-trips the original text', async t => {
  const location = await directory(t); const secure = encryption();
  const store = new EncryptedDraftStore(location, secure, async () => true, { guide: true });
  const code = '020abcDEF+_=/TFTSet19';
  const guide = { name: '시작용 공략', notes: '정적 메모', releaseId: 'test-release', units: draft().units };
  assert.equal((await store.save(A, { deck: guide, plannerCode: code })).persisted, true);
  assert.equal(await new EncryptedDraftStore(location, secure, async () => true).load(A), null);
  const restored = new EncryptedDraftStore(location, secure, async () => true, { guide: true });
  assert.equal((await restored.load(A)).plannerCode, code);
  assert.equal(await restored.load(B), null);
  for (const invalid of ['TFTGG:124ab', 'https://example.test/', 'A\nB0123']) assert.equal(sanitizePlannerCode(invalid), undefined);
  await restored.clear(A);
  assert.equal(await restored.load(A), null);
});
