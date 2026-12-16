'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, Menu, Tray, clipboard, dialog, ipcMain, protocol, session, screen, safeStorage } = require('electron');
const {
  BridgePolicyError, validateApiRequest, sanitizeGuideDeck, validateCopyText, isTrustedIpcEvent, validateDraftScope, validateGuideDisplay, starterQuery,
} = require('./bridge-policy.cjs');
const { SettingsStore, EncryptedTokenStore } = require('./storage.cjs');
const { DesktopApiClient } = require('./api-client.cjs');
const { createLocalContentHandler } = require('./local-content.cjs');
const { createUpdateController } = require('./updates.cjs');
const { developmentTestProfile } = require('./test-profile.cjs');
const { ClientStatusMonitor } = require('./client-status.cjs');
const { globalShortcut } = require('electron');
const guideShortcut = 'Control+Shift+G';
let shortcutActive = false;

function registerGuideShortcut(window) {
  try {
    shortcutActive = globalShortcut.register(guideShortcut, () => {
      if (window.isDestroyed()) return;
      if (window.isVisible() && !window.isMinimized()) window.minimize();
      else if (window.isMinimized()) window.restore();
      else window.showInactive();
    });
  } catch { shortcutActive = false; }
  window.once('closed', () => {
    if (shortcutActive) globalShortcut.unregister(guideShortcut);
    shortcutActive = false;
  });
}
const { EncryptedDraftStore } = require('./draft-store.cjs');
const { createAutoGuideWatcher } = require('./auto-guide.cjs');
const { createGuideWindowState } = require('./guide-window.cjs');
const starterGuide = require('./starter-guide.json');

const isolatedTestProfile = developmentTestProfile(process.argv, app.isPackaged);
if (isolatedTestProfile) {
  fs.mkdirSync(isolatedTestProfile, { recursive: true });
  app.setPath('userData', isolatedTestProfile);
}

protocol.registerSchemesAsPrivileged([{
  scheme: 'tftgg', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);
app.enableSandbox();
app.setAppUserModelId('com.tftgg.desktop');

const records = new Map();
const windowBackground = '#111522';
const developmentRenderer = !app.isPackaged && process.argv.includes('--dev');
const rendererOrigin = developmentRenderer ? 'http://127.0.0.1:5173' : 'tftgg://app';
const rendererDocument = `${rendererOrigin}/index.html`;
const appIcon = path.join(__dirname, '../dist/app-icon.png');
const installed = app.isPackaged && process.platform === 'win32'
  && fs.existsSync(path.join(path.dirname(process.execPath), '.tftgg-installed'));
let mainWindow;
let guideWindow;
let guideWindowState;
let tray;
let settingsStore;
let tokenStore;
let apiClient;
let updates;
let draftStore;
let pinnedGuideStore;
const clientStatusMonitor = new ClientStatusMonitor();
const practiceStatusMonitor = new ClientStatusMonitor({ includeLeagueGame: true });
let quitting = false;
let automationRevision = 0;

function guard(event, { mainOnly = false } = {}) {
  const record = records.get(event.sender.id);
  if (!isTrustedIpcEvent(event, record) || (mainOnly && record.role !== 'main')) throw new BridgePolicyError();
  return record;
}

function registerHandler(channel, handler, options) {
  ipcMain.handle(channel, async (event, input) => {
    try {
      const record = guard(event, options);
      return await handler(input, record);
    } catch (error) {
      // IPC must never expose filesystem paths, tokens, raw fetch errors or causes.
      throw new Error(error instanceof BridgePolicyError ? error.message : '앱 요청을 처리하지 못했습니다. 다시 시도해 주세요.');
    }
  });
}

function isLocalDocument(url) {
  try {
    const parsed = new URL(url);
    const origin = parsed.protocol === 'tftgg:' ? `${parsed.protocol}//${parsed.host}` : parsed.origin;
    return origin === rendererOrigin && ['/index.html', '/'].includes(parsed.pathname)
      && !parsed.username && !parsed.password;
  } catch { return false; }
}

function secureWindow(window, role, guide = null) {
  const contentsId = window.webContents.id;
  const record = { window, role, guide, origin: rendererOrigin };
  records.set(contentsId, record);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => { if (!isLocalDocument(url)) event.preventDefault(); });
  window.webContents.on('will-redirect', (event) => event.preventDefault());
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  window.on('closed', () => records.delete(contentsId));
  return record;
}

const webPreferences = () => ({
  preload: path.join(__dirname, 'preload.cjs'),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  devTools: !app.isPackaged,
});

async function createMainWindow() {
  const window = new BrowserWindow({
    title: 'TFTGG', icon: appIcon, width: 1440, height: 900, minWidth: 900, minHeight: 600,
    show: false, backgroundColor: windowBackground, webPreferences: webPreferences(),
  });
  mainWindow = window;
  secureWindow(window, 'main');
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
    if (!quitting && !tray) app.quit();
  });
  try { await window.loadURL(rendererDocument + (process.argv.includes('--review') ? '?review=1' : '')); }
  catch (error) { if (!window.isDestroyed()) window.close(); throw error; }
}

async function showWorkspace() {
  if (quitting) return;
  if (!mainWindow || mainWindow.isDestroyed()) {
    await createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.webContents.isLoadingMainFrame()) mainWindow.show();
  mainWindow.focus();
}

async function openGuide(guide, { passive = false, isCurrent = () => true, level = 7 } = {}) {
  // Manual match previews must work before access checks or a first saved purchase.
  const guideUrl = `${rendererDocument}?guide=1${guide.catalog ? '&' + starterQuery(level) : ''}`;
  const destination = passive ? guideUrl + '&auto=1' : guideUrl;
  const existing = guideWindow;
  if (existing && !existing.isDestroyed()) {
    if (passive && (existing.isVisible() || existing.isMinimized())) return;
    const record = records.get(existing.webContents.id);
    record.guide = guide;
    record.manual = !passive;
    await existing.loadURL(destination);
    if (existing.isDestroyed() || record.guide !== guide) return;
    if (!passive) {
      if (existing.isMinimized()) existing.restore();
      existing.show();
      existing.focus();
    } else if (isCurrent()) existing.showInactive();
    return;
  }
  const geometry = guideWindowState.options();
  const window = new BrowserWindow({
    title: 'TFTGG · 시작 공략', icon: appIcon, ...geometry,
    skipTaskbar: false, show: false,
    backgroundColor: windowBackground, webPreferences: webPreferences(),
  });
  guideWindow = window;
  guideWindowState.track(window);
  registerGuideShortcut(window);
  const record = secureWindow(window, 'guide', guide);
  record.manual = !passive;
  window.setMenu(null);
  window.once('ready-to-show', () => {
    if (window.isDestroyed()) return;
    // Windows can add the resize frame again when opening against a display edge.
    // Reapply outer DIPs after native creation so repeated starts do not grow the guide.
    const {x,y,width,height}=geometry;
    window.setBounds({x,y,width,height});
    if (record.manual) window.show();
    else if (isCurrent()) window.showInactive();
    else window.close();
  });
  window.on('closed', () => { if (guideWindow === window) guideWindow = null; });
  try { await window.loadURL(destination); }
  catch (error) { if (!window.isDestroyed()) window.close(); throw error; }
}

const autoGuideWatcher = createAutoGuideWatcher({
  getStatus: () => clientStatusMonitor.get(settingsStore.get().clientDetectionEnabled),
  showGuide: (guide, isCurrent) => openGuide(guide, { passive: true, isCurrent }),
});

async function resolveStartupGuide(apiBaseUrl) {
  const pinned = await pinnedGuideStore.load(apiBaseUrl).catch(() => null);
  return pinned ? { ...pinned, apiBaseUrl } : { ...starterGuide, apiBaseUrl, plannerCode: null };
}

async function configureAutoGuide({ showOnInitialDetection = false } = {}) {
  const revision = ++automationRevision;
  autoGuideWatcher.setTarget(null);
  const settings = settingsStore.get();
  if (quitting || process.platform !== 'win32' || !settings.clientDetectionEnabled) return;
  const guide = await resolveStartupGuide(settings.apiBaseUrl);
  if (!quitting && revision === automationRevision) {
    clientStatusMonitor.invalidate();
    autoGuideWatcher.setTarget(guide, { showOnInitialDetection });
  }
}

function installTray() {
  tray = new Tray(appIcon);
  tray.setToolTip('TFTGG');
  const openWorkspace = () => { void showWorkspace().catch(showStartupError); };
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '작업공간 열기', click: openWorkspace },
    { label: '시작 공략 보기', click: () => {
      void resolveStartupGuide(settingsStore.get().apiBaseUrl)
        .then(guide => quitting ? undefined : openGuide(guide)).catch(showStartupError);
    } },
    { type: 'separator' },
    { label: '종료', click: () => app.quit() },
  ]));
  tray.on('double-click', openWorkspace);
}

function showStartupError() {
  dialog.showErrorBox('TFTGG 실행 오류', '앱 화면을 불러오지 못했습니다. 설치 파일을 확인하거나 앱을 다시 실행해 주세요.');
}

function summarizePinnedGuide(snapshot) {
  if (!snapshot) return null;
  return { name: snapshot.deck.name, unitCount: snapshot.deck.units.length,
    releaseId: snapshot.deck.releaseId, plannerCodeAttached: Boolean(snapshot.plannerCode),
    savedAt: snapshot.savedAt, persisted: snapshot.persisted };
}

function installBridge() {
  registerHandler('tftgg:guide-display', (input, record) => {
    const { opacity, alwaysOnTop } = validateGuideDisplay(input, record.role);
    if (opacity !== null) record.window.setOpacity(opacity / 100);
    if (alwaysOnTop !== undefined) record.window.setAlwaysOnTop(alwaysOnTop);
    return { shortcutActive, opacity: Math.round(record.window.getOpacity() * 100), alwaysOnTop: record.window.isAlwaysOnTop() };
  });
  registerHandler('tftgg:api', async (request, record) => {
    const validated = validateApiRequest(request);
    // The guide needs public catalog data, never write access to a workspace.
    if (record.role === 'guide' && (validated.authenticated || validated.method !== 'GET')) throw new BridgePolicyError();
    return apiClient.request(request, record.guide?.apiBaseUrl);
  });
  registerHandler('tftgg:get-settings', () => settingsStore.get());
  registerHandler('tftgg:set-settings', async (settings) => {
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)
        || Object.keys(settings).some(key => !['apiBaseUrl', 'clientDetectionEnabled'].includes(key))
        || (settings.apiBaseUrl === undefined && settings.clientDetectionEnabled === undefined)
        || (settings.clientDetectionEnabled !== undefined && typeof settings.clientDetectionEnabled !== 'boolean')) throw new BridgePolicyError();
    const before = settingsStore.get();
    await settingsStore.set(settings);
    const after = settingsStore.get();
    if (!after.clientDetectionEnabled) clientStatusMonitor.invalidate();
    if (before.apiBaseUrl !== after.apiBaseUrl || before.clientDetectionEnabled !== after.clientDetectionEnabled) void configureAutoGuide();
  }, { mainOnly: true });
  registerHandler('tftgg:get-client-status', () => clientStatusMonitor.get(settingsStore.get().clientDetectionEnabled), { mainOnly: true });
  registerHandler('tftgg:review', () => reviewSession.read(practiceStatusMonitor), { mainOnly: true });
  registerHandler('tftgg:get-practice-status', fresh => practiceStatusMonitor.get(true, { fresh: fresh === true }), { mainOnly: true });
  registerHandler('tftgg:get-draft', (input) => draftStore.load(validateDraftScope(input, settingsStore.get().apiBaseUrl)), { mainOnly: true });
  registerHandler('tftgg:save-draft', (input) => draftStore.save(validateDraftScope(input, settingsStore.get().apiBaseUrl, true), { deck: input.deck }), { mainOnly: true });
  registerHandler('tftgg:clear-draft', (input) => draftStore.clear(validateDraftScope(input, settingsStore.get().apiBaseUrl)), { mainOnly: true });
  registerHandler('tftgg:get-pinned-guide', async (input) => {
    const base = validateDraftScope(input, settingsStore.get().apiBaseUrl);
    return summarizePinnedGuide(await pinnedGuideStore.load(base));
  }, { mainOnly: true });
  registerHandler('tftgg:pin-guide', async (input) => {
    const keys = ['apiBaseUrl', 'deck', 'plannerCode'];
    if (!input || typeof input !== 'object' || Array.isArray(input)
        || Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) throw new BridgePolicyError();
    const base = validateDraftScope({ apiBaseUrl: input.apiBaseUrl }, settingsStore.get().apiBaseUrl);
    await pinnedGuideStore.load(base);
    validateDraftScope({ apiBaseUrl: base }, settingsStore.get().apiBaseUrl);
    await pinnedGuideStore.save(base, { deck: input.deck, plannerCode: input.plannerCode });
    void configureAutoGuide();
    return summarizePinnedGuide(await pinnedGuideStore.load(base));
  }, { mainOnly: true });
  registerHandler('tftgg:clear-pinned-guide', async (input) => {
    const base = validateDraftScope(input, settingsStore.get().apiBaseUrl);
    await pinnedGuideStore.clear(base);
    void configureAutoGuide();
  }, { mainOnly: true });
  registerHandler('tftgg:open-pinned-guide', async (input) => {
    const base = validateDraftScope(input, settingsStore.get().apiBaseUrl);
    const snapshot = await pinnedGuideStore.load(base);
    if (!snapshot) throw new BridgePolicyError('먼저 시작 공략을 지정해 주세요.');
    validateDraftScope(input, settingsStore.get().apiBaseUrl);
    await openGuide({ ...snapshot, apiBaseUrl: base });
  }, { mainOnly: true });
  registerHandler('tftgg:copy-text', (text) => { clipboard.writeText(validateCopyText(text)); });
  registerHandler('tftgg:open-starter-guide', async level => {
    if (level === undefined) throw new BridgePolicyError();
    await openGuide({ ...starterGuide, plannerCode: null, apiBaseUrl: settingsStore.get().apiBaseUrl }, { level });
  }, { mainOnly: true });
  registerHandler('tftgg:open-guide', async (input) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)
        || Object.keys(input).length !== 1 || !Object.hasOwn(input, 'deck')) throw new BridgePolicyError();
    await openGuide({ deck: sanitizeGuideDeck(input.deck), plannerCode: null, apiBaseUrl: settingsStore.get().apiBaseUrl });
  }, { mainOnly: true });
  registerHandler('tftgg:get-guide-deck', (_input, record) => record.role === 'guide' ? structuredClone(record.guide.deck) : null);
  registerHandler('tftgg:get-guide-catalog', (_input, record) => record.role === 'guide' ? structuredClone(record.guide.catalog ?? null) : null);
  registerHandler('tftgg:get-guide-planner-code', (_input, record) => record.role === 'guide' ? record.guide.plannerCode : null);
  registerHandler('tftgg:get-app-info', async () => ({
    version: app.getVersion(), packaged: app.isPackaged,
    ...updates.info(), tokenStorage: await tokenStore.canPersist() ? 'os-encrypted' : 'memory-only',
  }));
}

function installMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: '파일', submenu: [{ label: '종료', accelerator: 'CommandOrControl+Q', click: () => app.quit() }] },
    { label: '보기', submenu: [
      { role: 'reload', label: '새로고침' },
      { role: 'resetZoom', label: '기본 크기' },
      { role: 'zoomIn', label: '확대' },
      { role: 'zoomOut', label: '축소' },
      ...(!app.isPackaged ? [{ role: 'toggleDevTools', label: '개발자 도구' }] : []),
    ] },
    { label: '도움말', submenu: [
      { label: '업데이트 상태', click: () => { void updates.check(); } },
      { label: '앱 정보', click: () => { void dialog.showMessageBox(mainWindow, {
        type: 'info', title: 'TFTGG', message: `TFTGG ${app.getVersion()}`,
        detail: '로컬 검증용 Windows 앱입니다. 지정된 덱을 별도 공략 창에서 볼 수 있어요.\n\n' + updates.info().updateMessage,
      }); } },
    ] },
  ]));
}

let reviewSession;
const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();
else {
  const approvedRuntime = require('../package.json').overwolf?.packages?.includes('gep')
    && process.env.OW_CLI_EMAIL && process.env.OW_CLI_API_KEY;
  reviewSession = require('./ow-session.cjs').createReviewSession(approvedRuntime ? app.overwolf?.packages : null);
  let workspaceRequested = !installed || !process.argv.includes('--background');
  app.on('second-instance', (_event, argv) => {
    if (installed && argv.includes('--background')) return;
    workspaceRequested = true;
    if (apiClient) void showWorkspace().catch(showStartupError);
  });
  app.on('before-quit', () => {
    quitting = true;
    autoGuideWatcher.setTarget(null);
    tray?.destroy();
    tray = null;
  });
  app.on('window-all-closed', () => { if (!tray && !quitting) app.quit(); });
  app.whenReady().then(async () => {
    protocol.handle('tftgg', createLocalContentHandler(path.join(__dirname, '../dist')));
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    settingsStore = new SettingsStore(app.getPath('userData'), { defaultClientDetectionEnabled: installed });
    await settingsStore.load();
    guideWindowState = createGuideWindowState(app.getPath('userData'), screen);
    tokenStore = new EncryptedTokenStore(app.getPath('userData'), safeStorage);
    draftStore = new EncryptedDraftStore(app.getPath('userData'), safeStorage, () => tokenStore.canPersist());
    pinnedGuideStore = new EncryptedDraftStore(app.getPath('userData'), safeStorage, () => tokenStore.canPersist(), { guide: true });
    apiClient = new DesktopApiClient({ getApiBaseUrl: () => settingsStore.get().apiBaseUrl, tokenStore });
    updates = createUpdateController({ app, dialog, getWindow: () => mainWindow });
    installBridge();
    installMenu();
    if (installed) installTray();
    void configureAutoGuide({ showOnInitialDetection: installed });
    if (workspaceRequested) await showWorkspace();
  }).catch(() => {
    showStartupError();
    app.exit(1);
  });
}
