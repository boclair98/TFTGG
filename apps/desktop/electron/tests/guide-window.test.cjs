'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createGuideWindowState } = require('../guide-window.cjs');
const { BridgePolicyError, validateGuideDisplay, starterQuery } = require('../bridge-policy.cjs');

test('정적 공략만 허용하고 미리보기 단계와 별도 덱 레벨을 URL에 보존한다',()=>{
  const build='ab'.repeat(32);
  assert.equal(starterQuery({matchStage:1}),'level=2&match=1&preview=1');
  assert.equal(starterQuery({build,level:9}),`level=9&build=${build}`);
  assert.equal(starterQuery({build,level:6,round:'3-5'}),`level=6&build=${build}&round=3-5`);
  for (const invalid of [undefined,'2',0,10,{matchStage:3},{matchStage:0,other:true},{build,level:11},
    {build,level:1,round:'1-5'},{build,level:6,round:'3-5&auto=1'},{build,level:7,round:['4-1']},
    {build,level:1.5},{build:`${build}&auto=1`,level:2},{build,level:3,game:true}]) {
    assert.throws(()=>starterQuery(invalid),BridgePolicyError);
  }
});

const primary = { id: 1, workArea: { x: 0, y: 40, width: 1440, height: 960 } };
const secondary = { id: 2, workArea: { x: -1600, y: -80, width: 1600, height: 1000 } };
const defaults = { x: 956, y: 64, width: 460, height: 820, minWidth: 340, minHeight: 480, alwaysOnTop: true };

async function setup(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'tftgg-guide-window-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const screen = Object.assign(new EventEmitter(), {
    displays: [primary, secondary],
    getAllDisplays() { return this.displays; },
    getCursorScreenPoint: () => ({ x: 10, y: 60 }),
    getDisplayNearestPoint() { return this.displays[0]; },
    getDisplayMatching({ x }) { return this.displays.find(({ workArea }) => x >= workArea.x && x < workArea.x + workArea.width) ?? this.displays[0]; },
  });
  const window = Object.assign(new EventEmitter(), {
    bounds: { x: -1380, y: -20, width: 600, height: 760 }, minimum: [340, 480], normal: true, pinned: true,
    isDestroyed: () => false,
    isNormal() { return this.normal; },
    isAlwaysOnTop() { return this.pinned; },
    getNormalBounds() { return this.bounds; },
    setBounds(bounds) { this.bounds = bounds; },
    getMinimumSize() { return this.minimum; },
    setMinimumSize(...size) { this.minimum = size; },
    close() { this.emit('close'); this.emit('closed'); },
  });
  return { directory, screen, window, load: () => createGuideWindowState(directory, screen) };
}

test('guide close flushes the normal size and unpinned state even when minimized; monitor offsets follow a moved taskbar', async t => {
  const { screen, window, load } = await setup(t);
  const state = load();
  assert.deepEqual(state.options(), defaults);
  state.track(window);
  window.emit('move');
  window.pinned = false;
  window.emit('always-on-top-changed');
  window.normal = false;
  window.close();
  assert.deepEqual(screen.eventNames(), []);
  const restored = { ...defaults, ...window.bounds, alwaysOnTop: false };
  assert.deepEqual(state.options(), restored);
  assert.deepEqual(load().options(), restored);
  screen.displays = [primary, { id: secondary.id, workArea: { x: 1440, y: 10, width: 1600, height: 900 } }];
  assert.deepEqual(load().options(), { ...restored, x: 1660, y: 70 });
  screen.displays = [primary];
  assert.deepEqual(load().options(), { ...restored, x: 816, y: 64 });
});

test('display removal, a tiny work area and off-screen moves recover without restoring a minimized guide', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { screen, window, load } = await setup(t);
  load().track(window);
  const tiny = { x: 10, y: 35, width: 318, height: 426 };
  screen.displays = [{ id: primary.id, workArea: tiny }];
  window.normal = false;
  screen.emit('display-removed');
  t.mock.timers.tick(500);
  assert.equal(window.bounds.x, -1380);
  window.normal = true;
  window.emit('restore');
  t.mock.timers.tick(500);
  assert.deepEqual(window.minimum, [318, 426]);
  assert.deepEqual(window.bounds, tiny);
  screen.displays = [primary];
  screen.emit('display-metrics-changed');
  t.mock.timers.tick(500);
  assert.deepEqual(window.minimum, [340, 480]);
  assert.deepEqual(window.bounds, { x: 10, y: 40, width: 340, height: 480 });
  window.bounds = { x: 4700, y: -4000, width: 480, height: 550 };
  window.emit('move');
  window.emit('resize');
  t.mock.timers.tick(500);
  assert.deepEqual(window.bounds, { x: 960, y: 40, width: 480, height: 550 });
  window.pinned = false;
  window.emit('always-on-top-changed');
  t.mock.timers.tick(500);
  assert.deepEqual(load().options(), { ...defaults, ...window.bounds, alwaysOnTop: false });
  window.close();
});

test('damaged or oversized window preferences cannot inject BrowserWindow options or alter detection settings', async t => {
  const { directory, window, load } = await setup(t);
  const filename = path.join(directory, 'guide-window.json');
  const settings = path.join(directory, 'settings.json');
  await fs.writeFile(settings, '{"clientDetectionEnabled":false}');
  const placement = { displayId: 1, left: -200, top: 9999, width: 9999, height: 1 };
  for (const text of ['{', 'null', '[]', JSON.stringify({ ...placement, width: '500', alwaysOnTop: 'false' }),
    JSON.stringify({ ...placement, height: -1 }), JSON.stringify({ ...placement, alwaysOnTop: false, extra: 'x'.repeat(5000) })]) {
    await fs.writeFile(filename, text);
    assert.deepEqual(load().options(), defaults);
  }
  await fs.writeFile(filename, JSON.stringify({ ...placement, alwaysOnTop: false, webPreferences: { nodeIntegration: true } }));
  assert.deepEqual(load().options(), { ...defaults, x: 0, y: 520, width: 1440, height: 480, alwaysOnTop: false });
  await fs.writeFile(filename, 'broken');
  load().track(window);
  window.close();
  assert.deepEqual(load().options(), { ...defaults, ...window.bounds });
  assert.equal(await fs.readFile(settings, 'utf8'), '{"clientDetectionEnabled":false}');
});

test('only the guide can query or change its opacity and pin through the preload bridge', async () => {
  let bridge;
  const source = await fs.readFile(path.join(__dirname, '../preload.cjs'), 'utf8');
  vm.runInNewContext(source, { require: () => ({
    contextBridge: { exposeInMainWorld: (_name, api) => { bridge = api; } },
    ipcRenderer: { invoke(channel, input) {
      assert.equal(channel, 'tftgg:guide-display');
      return validateGuideDisplay(structuredClone(input), 'guide');
    } },
  }) });
  assert.deepEqual(bridge.guideDisplay(null), { opacity: null, alwaysOnTop: undefined });
  assert.deepEqual(bridge.guideDisplay(null, false), { opacity: null, alwaysOnTop: false });
  assert.deepEqual(bridge.guideDisplay(80, true), { opacity: 80, alwaysOnTop: true });
  for (const opacity of [100, 90, 80, null]) {
    assert.deepEqual(bridge.guideDisplay(opacity), validateGuideDisplay(opacity, 'guide'));
    assert.throws(() => validateGuideDisplay({ opacity, alwaysOnTop: false }, 'main'), BridgePolicyError);
  }
  for (const opacity of [undefined, false, 0, 85, '90', { opacity: null, alwaysOnTop: false }]) {
    assert.throws(() => bridge.guideDisplay(opacity), BridgePolicyError);
  }
  for (const pin of [1, 'false', null, {}, []]) assert.throws(() => bridge.guideDisplay(90, pin), BridgePolicyError);
  assert.throws(() => validateGuideDisplay({ alwaysOnTop: true }, 'guide'), BridgePolicyError);
  assert.throws(() => validateGuideDisplay({ opacity: 100, x: 0 }, 'guide'), BridgePolicyError);
});
