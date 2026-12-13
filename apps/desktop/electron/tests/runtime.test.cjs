'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  validateApiBaseUrl, validateApiRequest, sanitizeGuideDeck, validateCopyText, isTrustedIpcEvent,
} = require('../bridge-policy.cjs');
const { SettingsStore, EncryptedTokenStore } = require('../storage.cjs');
const { DesktopApiClient } = require('../api-client.cjs');
const { createLocalContentHandler } = require('../local-content.cjs');
const { createUpdateController } = require('../updates.cjs');
const packageConfig = require('../../electron-builder.config.cjs');
const { developmentTestProfile } = require('../test-profile.cjs');

const TOKEN = 'test-workspace-credential-00000000';
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const deck = () => ({
  name: '테스트 덱', notes: '사용자가 선택한 정적 메모', releaseId: 'test-release',
  units: [
    { instanceId: 'unit-a', characterId: 'test-character', starLevel: 2, itemIds: [], cell: 0 },
    { instanceId: 'unit-b', characterId: 'test-character', starLevel: 1, itemIds: [], cell: null },
  ],
});

async function temporaryDirectory(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'tftgg-runtime-test-'));
  t.after(async () => {
    const resolved = path.resolve(directory);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep));
    assert.ok(path.basename(resolved).startsWith('tftgg-runtime-test-'));
    await fs.rm(resolved, { recursive: true, force: true });
  });
  return directory;
}

function mockSafeStorage() {
  const key = crypto.randomBytes(32);
  return {
    isAsyncEncryptionAvailable: async () => true,
    async encryptStringAsync(plaintext) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
    },
    async decryptStringAsync(buffer) {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, buffer.subarray(0, 12));
      decipher.setAuthTag(buffer.subarray(12, 28));
      return { result: Buffer.concat([decipher.update(buffer.subarray(28)), decipher.final()]).toString('utf8'), shouldReEncrypt: false };
    },
  };
}

test('API settings accept HTTPS and loopback HTTP, rejecting remote HTTP and URL credentials', () => {
  for (const address of ['http://127.0.0.1:8080', 'http://localhost:8080/', 'http://[::1]:8080', 'https://api.example.test']) {
    assert.equal(validateApiBaseUrl(address), new URL(address).origin);
  }
  for (const address of [
    'http://192.168.1.20:8080', 'http://api.example.test', 'file:///tmp/api', 'ftp://example.test',
    'https://user:password@example.test', 'https://example.test/api', 'https://example.test?token=x',
    'https://example.test#fragment', 'http://localhost.evil.test', ' https://example.test',
    'https://example.test\n', 'javascript:alert(1)',
  ]) assert.throws(() => validateApiBaseUrl(address));
});

test('bridge request whitelist separates public and workspace routes', () => {
  const publicPaths = [
    '/api/health', '/api/v1/catalog', '/api/v1/catalog/tft-set-19-19.1.0-ko_KR',
    '/api/v1/compositions?page=0&size=30&search=%ED%85%8C%EC%8A%A4%ED%8A%B8',
    '/api/v1/compositions/test-composition', '/api/v1/shared-decks/test-share',
  ];
  for (const route of publicPaths) assert.equal(validateApiRequest({ method: 'GET', path: route }).authenticated, false);
  for (const request of [
    { method: 'GET', path: '/api/v1/decks?page=0&size=30' },
    { method: 'GET', path: '/api/v1/decks/test-id' },
    { method: 'POST', path: '/api/v1/decks', body: deck() },
    { method: 'PUT', path: '/api/v1/decks/test-id', body: { ...deck(), revision: 1 } },
    { method: 'DELETE', path: '/api/v1/decks/test-id' },
    { method: 'POST', path: '/api/v1/decks/test-id/share' },
    { method: 'DELETE', path: '/api/v1/decks/test-id/shares' },
  ]) assert.equal(validateApiRequest(request).authenticated, true);
});

test('bridge rejects internal/session routes, arbitrary URLs, credentials, traversal, methods and headers', () => {
  const forbidden = [
    { method: 'POST', path: '/api/internal/matches', body: {} },
    { method: 'POST', path: '/api/internal/catalog', body: {} },
    { method: 'POST', path: '/api/v1/sessions', body: {} },
    { method: 'GET', path: 'https://evil.test/api/v1/catalog' },
    { method: 'GET', path: '//evil.test/api/v1/catalog' },
    { method: 'GET', path: '/api/internal/../v1/catalog' },
    { method: 'GET', path: '/api/v1/decks/%2e%2e/catalog' },
    { method: 'GET', path: '/api/v1/catalog#fragment' },
    { method: 'GET', path: '/api/v1/catalog?api_key=unsafe' },
    { method: 'GET', path: `/api/v1/catalog/${'x'.repeat(161)}` },
    { method: 'GET', path: '/api/v1/catalog/tft-set-19%2Fsecret' },
    { method: 'POST', path: '/api/v1/catalog/test-release', body: {} },
    { method: 'GET', path: '/api/v1/decks/test-id/shares' },
    { method: 'GET', path: '/api/v1/decks?page=0&page=1' },
    { method: 'GET', path: '/api/v1/decks?size=101' },
    { method: 'PATCH', path: '/api/v1/decks/test-id', body: {} },
    { method: 'GET', path: '/api/v1/catalog', headers: { Authorization: 'unsafe' } },
    { method: 'GET', path: '/api/v1/catalog', body: {} },
    { method: 'POST', path: '/api/v1/decks', body: JSON.parse('{"__proto__":{"polluted":true}}') },
    { method: 'POST', path: '/api/v1/decks', body: { value: 'x'.repeat(300_000) } },
  ];
  for (const request of forbidden) assert.throws(() => validateApiRequest(request));
});

test('IPC trusts only the registered window main frame and exact origin', () => {
  const frame = { origin: 'tftgg://app' };
  const contents = { mainFrame: frame };
  const record = { window: { isDestroyed: () => false, webContents: contents }, origin: 'tftgg://app' };
  assert.equal(isTrustedIpcEvent({ sender: contents, senderFrame: frame }, record), true);
  assert.equal(isTrustedIpcEvent({ sender: contents, senderFrame: { origin: 'tftgg://app' } }, record), false);
  assert.equal(isTrustedIpcEvent({ sender: { mainFrame: frame }, senderFrame: frame }, record), false);
  frame.origin = 'https://evil.test';
  assert.equal(isTrustedIpcEvent({ sender: contents, senderFrame: frame }, record), false);
  assert.equal(isTrustedIpcEvent({ sender: contents, senderFrame: null }, record), false);
});

test('guide snapshot keeps duplicate champions while rejecting conflicting instances/cells', () => {
  const input = { ...deck(), id: 'server-only-id', revision: 2, ignoredField: 'not copied' };
  const sanitized = sanitizeGuideDeck(input);
  assert.equal(sanitized.units[0].characterId, sanitized.units[1].characterId);
  assert.equal(sanitized.units.length, 2);
  assert.equal(sanitized.ignoredField, undefined);
  input.units[0].starLevel = 4;
  assert.equal(sanitized.units[0].starLevel, 2);
  const duplicate = deck();
  duplicate.units[1].instanceId = duplicate.units[0].instanceId;
  assert.throws(() => sanitizeGuideDeck(duplicate));
  const overlapping = deck();
  overlapping.units[1].cell = 0;
  assert.throws(() => sanitizeGuideDeck(overlapping));
  const outside = deck();
  outside.units[0].cell = 28;
  assert.throws(() => sanitizeGuideDeck(outside));
  const broadDraft = deck();
  broadDraft.notes = 'a'.repeat(10_000);
  broadDraft.units[0].itemIds = Array.from({ length: 16 }, (_, index) => `test-item-${index}`);
  assert.equal(sanitizeGuideDeck(broadDraft).units[0].itemIds.length, 16);
  const maximumDraft = deck();
  maximumDraft.notes = '가'.repeat(10_000);
  maximumDraft.units = Array.from({ length: 128 }, (_, index) => ({
    instanceId: `${'가'.repeat(155)}${index}`, characterId: '나'.repeat(160), starLevel: 4,
    itemIds: Array.from({ length: 16 }, () => '다'.repeat(160)), cell: null,
  }));
  assert.equal(sanitizeGuideDeck(maximumDraft).units.length, 128);
  assert.equal(validateApiRequest({ method: 'POST', path: '/api/v1/decks', body: maximumDraft }).authenticated, true);
  assert.equal(validateCopyText(JSON.stringify(maximumDraft)), JSON.stringify(maximumDraft));
  assert.equal(validateCopyText('TFTGG/1 테스트'), 'TFTGG/1 테스트');
  assert.throws(() => validateCopyText('x\u0000y'));
});

test('API bridge privately creates one session for concurrent requests, returning no bearer token', async () => {
  const calls = [];
  const saved = [];
  const client = new DesktopApiClient({
    getApiBaseUrl: () => 'http://127.0.0.1:8080',
    tokenStore: { load: async () => null, save: async (...args) => saved.push(args) },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith('/sessions')) return json({ token: TOKEN, workspaceId: 'test-workspace' }, 201);
      return json({ items: [], echoedAuthorization: TOKEN });
    },
  });
  const results = await Promise.all([client.request({ method: 'GET', path: '/api/v1/decks' }), client.request({ method: 'GET', path: '/api/v1/decks' })]);
  assert.equal(calls.filter(({ url }) => url.endsWith('/sessions')).length, 1);
  assert.equal(calls.length, 3);
  assert.equal(saved.length, 1);
  assert.ok(!JSON.stringify(results).includes(TOKEN));
  for (const { url, options } of calls) {
    assert.ok(!url.includes(TOKEN));
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.ok(options.signal instanceof AbortSignal);
    if (url.endsWith('/decks')) assert.equal(options.headers.Authorization, `Bearer ${TOKEN}`);
  }
});

test('public calls need no session and API address changes cannot forward a previous server token', async () => {
  let base = 'http://127.0.0.1:8080';
  const calls = [];
  const client = new DesktopApiClient({
    getApiBaseUrl: () => base,
    tokenStore: { load: async (origin) => origin === base && origin.includes('127.0.0.1') ? TOKEN : null, save: async () => false },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return url.endsWith('/sessions') ? json({ token: 'other-test-workspace-credential-0000' }, 201) : json({ items: [] });
    },
  });
  await client.request({ method: 'GET', path: '/api/v1/catalog' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.headers.Authorization, undefined);
  await client.request({ method: 'GET', path: '/api/v1/decks' });
  base = 'https://api.example.test';
  await client.request({ method: 'GET', path: '/api/v1/decks' });
  const remote = calls.filter(({ url }) => url.startsWith(base));
  assert.equal(remote.length, 2);
  assert.ok(!JSON.stringify(remote).includes(TOKEN));
});

test('invalid requests make no fetch and write failures are never automatically retried', async () => {
  let calls = 0;
  const client = new DesktopApiClient({
    getApiBaseUrl: () => 'http://127.0.0.1:8080',
    tokenStore: { load: async () => TOKEN, save: async () => true },
    fetchImpl: async () => { calls += 1; return json({ code: 'REVISION_CONFLICT', message: '새 버전을 확인해 주세요.' }, 409); },
  });
  assert.equal((await client.request({ method: 'POST', path: '/api/internal/matches', body: {} })).status, 400);
  assert.equal(calls, 0);
  const result = await client.request({ method: 'PUT', path: '/api/v1/decks/test-id', body: { ...deck(), revision: 1 } });
  assert.equal(result.status, 409);
  assert.equal(result.ok, false);
  assert.equal(calls, 1);
});

test('safeStorage unavailable keeps tokens in memory without a plaintext file', async (t) => {
  const directory = await temporaryDirectory(t);
  const store = new EncryptedTokenStore(directory, { isAsyncEncryptionAvailable: async () => false });
  assert.equal(await store.save('http://127.0.0.1:8080', TOKEN), false);
  assert.equal(await store.load('http://127.0.0.1:8080'), null);
  assert.deepEqual(await fs.readdir(directory), []);
});

test('token persistence stores encrypted bytes bound to one API origin and restores on relaunch', async (t) => {
  const directory = await temporaryDirectory(t);
  const encryption = mockSafeStorage();
  const store = new EncryptedTokenStore(directory, encryption);
  assert.equal(await store.save('http://127.0.0.1:8080', TOKEN), true);
  const filename = crypto.createHash('sha256').update('http://127.0.0.1:8080').digest('hex') + '.enc.json';
  const text = await fs.readFile(path.join(directory, 'workspace-tokens', filename), 'utf8');
  assert.ok(!text.includes(TOKEN));
  const restored = new EncryptedTokenStore(directory, encryption);
  assert.equal(await restored.load('http://127.0.0.1:8080'), TOKEN);
  assert.equal(await restored.load('https://other.example.test'), null);
});

test('settings store persists only the public address and rejects unsafe addresses', async (t) => {
  const directory = await temporaryDirectory(t);
  const store = new SettingsStore(directory);
  assert.deepEqual(await store.load(), { apiBaseUrl: 'http://127.0.0.1:8080', clientDetectionEnabled: false });
  await store.set({ apiBaseUrl: 'https://api.example.test' });
  const restored = new SettingsStore(directory);
  assert.deepEqual(await restored.load(), { apiBaseUrl: 'https://api.example.test', clientDetectionEnabled: false });
  assert.throws(() => store.set({ apiBaseUrl: 'http://remote.example.test' }));
  assert.equal(await fs.readFile(path.join(directory, 'settings.json'), 'utf8'), JSON.stringify({ apiBaseUrl: 'https://api.example.test', clientDetectionEnabled: false }, null, 2));
});

test('custom protocol serves built app content with CSP and cannot read outside dist', async (t) => {
  const directory = await temporaryDirectory(t);
  const dist = path.join(directory, 'dist');
  await fs.mkdir(dist);
  await fs.writeFile(path.join(dist, 'index.html'), '<!doctype html><title>test fixture</title>');
  await fs.writeFile(path.join(directory, 'outside.js'), 'outside fixture');
  const handle = createLocalContentHandler(dist);
  const response = await handle(new Request('tftgg://app/index.html'));
  assert.equal(response.status, 200);
  assert.ok(response.headers.get('Content-Security-Policy').includes("script-src 'self'"));
  assert.ok(response.headers.get('Content-Security-Policy').includes("connect-src 'none'"));
  for (const address of ['tftgg://app/..%2Foutside.js', 'tftgg://evil/index.html', 'file:///outside.js']) {
    assert.notEqual((await handle(new Request(address))).status, 200);
  }
  assert.equal((await handle(new Request('tftgg://app/index.html', { method: 'POST' }))).status, 403);
});

test('unconfigured updates do not load an updater, download, or install automatically', async () => {
  let messages = 0;
  let loads = 0;
  const controller = createUpdateController({
    app: { isPackaged: true }, getWindow: () => undefined,
    dialog: { showMessageBox: async () => { messages += 1; } },
    loadUpdater: () => { loads += 1; throw new Error('should not initialize'); },
  });
  assert.equal(controller.info().updateStatus, 'unconfigured');
  await controller.check();
  assert.equal(loads, 0);
  assert.equal(messages, 1);
});

test('HTTP feeds and unsigned releases remain unconfigured', () => {
  for (const config of [
    { feedUrl: 'http://updates.example.test', windowsCodeSigned: true },
    { feedUrl: 'https://updates.example.test', windowsCodeSigned: false },
  ]) {
    const controller = createUpdateController({ app: { isPackaged: true }, dialog: {}, getWindow: () => null, config });
    assert.equal(controller.info().updateStatus, 'unconfigured');
  }
});

test('installer configuration fixes an isolated app input, per-user scope, and never-publish scripts', () => {
  const pkg = require('../../package.json');
  assert.equal(packageConfig.directories.app, path.resolve(__dirname, '../..'));
  assert.deepEqual(packageConfig.files.filter((item) => !item.startsWith('!')), ['dist/**', 'electron/**', 'package.json']);
  assert.equal(packageConfig.publish, null);
  assert.equal(packageConfig.asar, true);
  assert.equal(packageConfig.nsis.perMachine, false);
  assert.equal(packageConfig.nsis.allowElevation, false);
  assert.equal(packageConfig.win.requestedExecutionLevel, 'asInvoker');
  assert.equal(packageConfig.nsis.runAfterFinish, false);
  assert.match(pkg.scripts['dist:win'], /--publish never/u);
});

test('development test profiles use only an explicit absolute path and packaged apps ignore the flag', () => {
  const directory = path.join(os.tmpdir(), 'tftgg-explicit-test-profile');
  assert.equal(developmentTestProfile([`--test-user-data-dir=${directory}`], false), path.resolve(directory));
  assert.equal(developmentTestProfile([`--test-user-data-dir=${directory}`], true), null);
  assert.equal(developmentTestProfile([], false), null);
  assert.throws(() => developmentTestProfile(['--test-user-data-dir=relative-path'], false));
  assert.throws(() => developmentTestProfile([`--test-user-data-dir=${directory}`, `--test-user-data-dir=${directory}`], false));
});
