import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validatePatch, watchPatch } from '../src/collection/patch-watch.mjs';

const pinned = '16.24.1';
const origin = 'https://ddragon.leagueoflegends.com';
const files = {
  champions: 'tft-champion.json', items: 'tft-item.json', traits: 'tft-trait.json',
  augments: 'tft-augments.json', stages: 'tft-stage-round-data.json', unlockables: 'tft-unlockable.json',
};

function row(group, id, name = '가상 항목') {
  const image = { group, full: `${id}.png` };
  if (group === 'tft-champion') image.icon = `${id}_icon.png`;
  return { id, name, image };
}

function fixture(version = pinned) {
  const resource = (type, data) => ({ type, version, data });
  const icons = name => Object.fromEntries(['Default', 'Active', 'Neutral', 'Victory', 'Defeat', 'Draw']
    .map(state => [state, { image: { group: 'tft-stage-round-data', full: `${name}_${state}.png` } }]));
  return {
    champions: resource('tft-champion', {
      DA_A: { ...row('tft-champion', 'DA_A'), cost: 1, tier: 1 },
      DA_B: { ...row('tft-champion', 'DA_B'), cost: 7, tier: 5 },
    }),
    items: resource('tft-item', { DA_I: row('tft-item', 'DA_I') }),
    traits: resource('tft-trait', { DA_T: row('tft-trait', 'DA_T') }),
    augments: resource('tft-augment', {
      'DA_P+': { ...row('tft-augment', 'DA_P+'), description: '첫 문장\n둘째 문장' },
    }),
    stages: resource('tft-stage-round-data', {
      Standard19: {
        stages: {
          1: { rounds: { 1: { name: 'DA_Intro' } } },
          2: { rounds: { 1: { name: 'DA_Intro' }, 2: { name: 'DA_Fight+' } } },
        },
        icons: { DA_Intro: icons('DA_Intro'), 'DA_Fight+': icons('DA_Fight+') },
      },
    }),
    unlockables: resource('tft-unlockable', {
      DA_B: {
        requiredPlayerLevel: 0, requiresPostCombatUnlock: false, fieldInCombat: true,
        conditions: [
          { name: 'DA_Gate1', requiredValue: 2, description: '조건 하나' },
          { name: 'DA_Gate2', requiredValue: 3, description: '조건 둘' },
        ],
      },
    }),
  };
}

function provider(resources, calls = []) {
  const version = resources.champions.version;
  const urls = new Map([[`${origin}/api/versions.json`, [version, '10.10.3216176', 'lolpatch_7.20']]]);
  for (const [kind, file] of Object.entries(files)) urls.set(`${origin}/cdn/${version}/data/ko_KR/${file}`, resources[kind]);
  return async (url, options) => {
    calls.push({ url, options });
    return urls.has(url) ? Response.json(urls.get(url)) : new Response(null, { status: 404 });
  };
}

async function workspace(t) {
  const directory = await mkdtemp(join(tmpdir(), 'tftgg-patch-watch-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const run = (resources = fixture(), options = {}) =>
    watchPatch({ directory, fetchImpl: provider(resources), ...options });
  const read = (name = 'last-good.json') => readFile(join(directory, name), 'utf8');
  const archives = async () => (await readdir(directory)).filter(file => /^\d.*\.json$/.test(file));
  return { directory, run, read, archives };
}

test('공식 versions와 최신 한국어 6종만 GET하고 원본 전체를 보존한다. 키 순서만 바뀌면 다시 쓰지 않는다', async t => {
  const { run, archives, read } = await workspace(t);
  const calls = [], resources = fixture();
  const first = await run(resources, { fetchImpl: provider(resources, calls) });
  assert.equal(first.status, 'first-observation');
  assert.equal(first.changes, null);
  assert.equal(first.livePatchVerified, false);
  assert.equal(first.autoApply, false);
  assert.equal(first.manualReviewRequired, true);
  assert.deepEqual(calls.map(c => c.url).sort(), [
    `${origin}/api/versions.json`, ...Object.values(files).map(file => `${origin}/cdn/${pinned}/data/ko_KR/${file}`),
  ].sort());
  for (const { options } of calls) {
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers, undefined);
    assert.equal(options.body, undefined);
    assert.ok(options.signal instanceof AbortSignal);
  }
  assert.deepEqual(first.counts.stages.Standard19, { stages: 2, rounds: 3, icons: 2 });
  assert.equal(first.counts.conditions, 2);
  const original = await read();
  assert.deepEqual(JSON.parse(original).resources, resources);
  resources.champions.data = { DA_B: resources.champions.data.DA_B, DA_A: resources.champions.data.DA_A };
  resources.items.data.DA_I.image = { full: 'DA_I.png', group: 'tft-item' };
  const again = await run(resources);
  assert.equal(again.status, 'unchanged');
  assert.deepEqual(again.lastGood, first.lastGood);
  assert.equal(await read(), original);
  assert.equal((await archives()).length, 1);
});

test('공식 목록만 수정되면 리소스 변경과 구분하고 바뀐 목록까지 보존한다', async t => {
  const { run, read } = await workspace(t);
  await run();
  const valid = provider(fixture());
  const versions = [pinned, '16.23.1', 'lolpatch_7.20'];
  const fetchImpl = (url, options) => url.endsWith('/versions.json') ? Response.json(versions) : valid(url, options);
  const next = await run(undefined, { fetchImpl });
  assert.equal(next.status, 'version-list-change');
  assert.deepEqual(next.versionListChanges, { added: ['16.23.1'], removed: ['10.10.3216176'], changed: true });
  assert.deepEqual(JSON.parse(await read()).versions, versions);
  assert.equal((await run(undefined, { fetchImpl })).status, 'unchanged');
});

test('같은 버전 안에서도 모든 종류의 깊은 변경, 추가와 삭제를 식별하고 과거 정상본을 유지한다', async t => {
  const { run, archives, read } = await workspace(t);
  const original = await run();
  const [archive] = await archives();
  const resources = fixture();
  resources.champions.data.DA_B.tier = 4;
  resources.items.data = { DA_New: row('tft-item', 'DA_New') };
  resources.traits.data.DA_T.name = '다른 이름';
  resources.augments.data['DA_P+'].description = '수정한 효과';
  const mode = resources.stages.data.Standard19;
  mode.stages[2].rounds[1].name = 'DA_Fight+';
  mode.icons.DA_Intro.Draw.image.full = 'DA_New.png';
  resources.unlockables.data.DA_B.conditions[1].requiredValue++;
  const next = await run(resources);
  assert.equal(next.status, 'same-version-change');
  assert.deepEqual(next.previous, original.lastGood);
  assert.deepEqual(next.changes.champions.changed, ['DA_B']);
  assert.deepEqual(next.changes.items, { added: ['DA_New'], removed: ['DA_I'], changed: [] });
  assert.deepEqual(next.changes.traits.changed, ['DA_T']);
  assert.deepEqual(next.changes.augments.changed, ['DA_P+']);
  assert.deepEqual(next.changes.stages.changed, ['Standard19/2-1', 'Standard19/icons/DA_Intro']);
  assert.deepEqual(next.changes.unlockables.changed, ['DA_B']);
  assert.equal((await archives()).length, 2);
  assert.deepEqual(JSON.parse(await read(archive)).resources, fixture());
  assert.deepEqual(JSON.parse(await read()).resources, resources);
});

test('새 번들은 내용이 같아도 기록한다. 숫자 버전 역행과 세트의 암묵적 전환을 막는다', async t => {
  const { run, read, archives } = await workspace(t);
  await run();
  const newer = await run(fixture('16.100.1'));
  assert.equal(newer.status, 'new-version');
  assert.equal(newer.embedded.versionChanged, true);
  assert.deepEqual(newer.changes.champions.changed, []);
  const rollback = await run(fixture('16.99.9'));
  assert.equal(rollback.error.code, 'VERSION_ROLLBACK');
  assert.deepEqual(rollback.lastGood, newer.lastGood);
  assert.equal(JSON.parse(await read()).bundleVersion, '16.100.1');
  const resources = fixture('17.1.1');
  resources.stages.data = { Standard20: resources.stages.data.Standard19 };
  const next = await run(resources);
  assert.equal(next.embedded.hasPinnedStandard, false);
  assert.equal(next.pinned.setNumber, 19);
  assert.equal(next.autoApply, false);
  assert.equal((await archives()).length, 3);
});

test('내장 공략과 같은 버전도 첫 검사에서 사라진 장비를 사용하는 조합 수와 그림 누락을 알린다', async t => {
  const { run, directory } = await workspace(t);
  const { catalog, decks } = JSON.parse(await readFile(new URL('../apps/desktop/src/guide-library.json', import.meta.url)));
  const missing = decks.find(d => d.equipment.length).equipment[0].item;
  const resources = fixture();
  resources.champions.data = Object.fromEntries(catalog.champions.map(({ id, name, cost }) =>
    [id, { ...row('tft-champion', id, name), cost, tier: 1 }]));
  resources.items.data = Object.fromEntries(catalog.items.filter(e => e.id !== missing)
    .map(({ id, name }) => [id, row('tft-item', id, name)]));
  resources.unlockables.data = { [catalog.champions[0].id]: resources.unlockables.data.DA_B };
  const result = await run(resources, { dryRun: true });
  assert.deepEqual(result.embedded.items.removed, [missing]);
  assert.deepEqual(result.embedded.missingItems, [missing]);
  assert.equal(result.embedded.affectedDecks, decks.filter(d => d.equipment.some(e => e.item === missing)).length);
  assert.deepEqual(result.embedded.artwork.augments.missingFromBundle, ['DA_P+.png']);
  assert.equal(result.lastGood, null);
  assert.deepEqual(await readdir(directory), []);
});

test('모든 엔트리와 추가 모드, 마지막 라운드·아이콘 상태·해금 조건까지 검사한다', () => {
  const invalid = [
    ['snapshot', r => { delete r.traits; }],
    ['champions', r => { r.champions.type = 'tft-trait'; }],
    ['items', r => { r.items.version = '17.1.1'; }],
    ['items', r => { r.items.data = {}; }],
    ['traits', r => { r.traits.data = []; }],
    ['traits', r => { r.traits.data.DA_T.extra = true; }],
    ['champions', r => { r.champions.data.DA_B.id = 'DA_A'; }],
    ['champions', r => { r.champions.data.DA_B.name = ' '; }],
    ['champions', r => { r.champions.data.DA_B.cost = 0; }],
    ['champions', r => { r.champions.data.DA_B.tier = 2.5; }],
    ['champions', r => { delete r.champions.data.DA_B.image.icon; }],
    ['items', r => { r.items.data.DA_I.image.group = 'tft-champion'; }],
    ['traits', r => { r.traits.data.DA_T.image.full = '../fake.png'; }],
    ['augments', r => { r.augments.data['DA_P+'].description = null; }],
    ['stages', r => { r.stages.data.Other = { icons: {}, stages: {} }; }],
    ['stages', r => { delete r.stages.data.Standard19.stages[1]; }],
    ['stages', r => { delete r.stages.data.Standard19.stages[2].rounds[1]; }],
    ['stages', r => { r.stages.data.Standard19.stages[2].rounds = {}; }],
    ['stages', r => { delete r.stages.data.Standard19.icons['DA_Fight+'].Draw; }],
    ['stages', r => { r.stages.data.Standard19.icons['DA_Fight+'].Draw.image.group = 'tft-trait'; }],
    ['stages', r => { r.stages.data.Standard19.stages[2].rounds[2].name = 'toString'; }],
    ['unlockables', r => { delete r.champions.data.DA_B; }],
    ['unlockables', r => { r.unlockables.data.DA_B.requiredPlayerLevel = -1; }],
    ['unlockables', r => { r.unlockables.data.DA_B.requiresPostCombatUnlock = 1; }],
    ['unlockables', r => { r.unlockables.data.DA_B.fieldInCombat = 'false'; }],
    ['unlockables', r => { r.unlockables.data.DA_B.conditions = []; }],
    ['unlockables', r => { r.unlockables.data.DA_B.conditions[1].name = 'DA_Gate1'; }],
    ['unlockables', r => { r.unlockables.data.DA_B.conditions[1].description = ''; }],
    ['unlockables', r => { r.unlockables.data.DA_B.conditions[1].requiredValue = null; }],
  ];
  for (const [kind, mutate] of invalid) {
    const resources = fixture();
    mutate(resources);
    assert.throws(() => validatePatch(resources, pinned), error => error.detail?.resource === kind, String(mutate));
  }
});

test('비정상 버전, 경로 주입, 중복과 역순 목록은 CDN 요청 전에 중단한다', async t => {
  const { run } = await workspace(t);
  for (const versions of [[], {}, [null], ['lolpatch_7.20'], ['../private'], [pinned, 'private'],
    [pinned, pinned], [pinned, '16.25.1'], ['16.23.1']]) {
    let calls = 0;
    const result = await run(undefined, { dryRun: true, fetchImpl: async () => {
      calls++;
      return Response.json(versions);
    } });
    assert.equal(calls, 1);
    assert.equal(result.status, 'failed');
    assert.equal(result.error.resource, 'versions');
    assert.equal(JSON.stringify(result).includes('private'), false);
  }
});

test('HTTP·본문·참조 실패를 격리하고 오류 본문과 경로 없이 이전 정상본을 유지한다', async t => {
  const { run, directory, read, archives } = await workspace(t);
  const original = await run();
  const saved = await read();
  const hidden = 'TEST_ONLY_DO_NOT_LOG';
  const cases = [
    ['NETWORK', () => { throw new Error(join(directory, hidden)); }],
    ['HTTP', () => new Response(hidden, { status: 503 })],
    ['NOT_JSON', () => new Response(hidden)],
    ['INVALID_JSON', () => new Response(hidden, { headers: { 'Content-Type': 'application/json' } })],
    ['TOO_LARGE', () => Response.json('x'.repeat(2 * 1024 * 1024))],
  ];
  const valid = provider(fixture('17.1.1'));
  for (const [code, fail] of cases) {
    const result = await run(undefined, { fetchImpl: (url, options) =>
      url.endsWith('tft-unlockable.json') ? fail() : valid(url, options) });
    assert.equal(result.error.code, code);
    assert.equal(result.error.resource, 'unlockables');
    assert.equal(result.status, 'failed');
    assert.equal(result.failureRecorded, true);
    assert.deepEqual(result.lastGood, original.lastGood);
    assert.equal(JSON.stringify(result).includes(hidden), false);
  }
  const invalid = fixture('17.1.1');
  invalid.unlockables.data = { [hidden]: invalid.unlockables.data.DA_B };
  assert.equal((await run(invalid)).error.code, 'MISSING_CHAMPION');
  invalid.stages.data.Standard19.stages[2].rounds[2].name = hidden;
  assert.equal((await run(invalid)).error.code, 'MISSING_ROUND_ICON');
  assert.equal(await read(), saved);
  assert.equal((await archives()).length, 1);
  const failures = await readdir(join(directory, 'quarantine'));
  assert.equal(failures.length, cases.length + 2);
  for (const name of failures) {
    const json = await read(join('quarantine', name));
    assert.equal(json.includes(hidden), false);
    assert.equal(json.includes(JSON.stringify(directory).slice(1, -1)), false);
    assert.equal(JSON.parse(json).status, 'failed');
  }
});

test('손상된 최신본은 오프라인에서도 복구하고, 유효한 JSON의 본문 변조와 이중 손상도 격리한다', async t => {
  const { run, read, directory, archives } = await workspace(t);
  const offline = { fetchImpl: async () => { throw new Error(); } };
  const first = await run();
  const [archive] = await archives();
  const expected = await read();
  await writeFile(join(directory, 'last-good.json'), '{broken');
  const dry = await run(undefined, { ...offline, dryRun: true });
  assert.equal(dry.local.corrupt, 1);
  assert.equal(await read(), '{broken');
  const restored = await run(undefined, offline);
  assert.equal(restored.status, 'failed');
  assert.deepEqual(restored.local, { corrupt: 1, restored: true });
  assert.deepEqual(restored.lastGood, first.lastGood);
  assert.equal(await read(), expected);

  const changed = JSON.parse(expected);
  changed.resources.items.data.DA_I.name = '변조된 이름';
  await writeFile(join(directory, archive), JSON.stringify(changed));
  const repaired = await run();
  assert.equal(repaired.status, 'unchanged');
  assert.deepEqual(repaired.local, { corrupt: 1, restored: true });
  assert.equal(await read(archive), expected);

  await run(fixture('17.1.1'));
  const latest = (await archives()).find(file => file.startsWith('17.1.1-'));
  await writeFile(join(directory, latest), expected);
  await writeFile(join(directory, 'last-good.json'), '{}');
  const fallback = await run(undefined, offline);
  assert.deepEqual(fallback.local, { corrupt: 2, restored: true });
  assert.deepEqual(fallback.lastGood, first.lastGood);
  assert.equal(await read(), expected);
  assert.equal((await readdir(join(directory, 'quarantine'))).filter(f => f.endsWith('.corrupt')).length, 4);
});

test('보관본 기록 후 정상본 교체가 실패해도 재시도에서 변경 목록이 사라지지 않는다', async t => {
  const {directory, run, read} = await workspace(t);
  const first = await run();
  const target = join(directory, 'last-good.json');
  const prior = join(directory, 'prior');
  const next = fixture('16.25.1');
  next.items.data.DA_I.name = '변경됨';
  const fetchNext = provider(next);
  const failure = await run(next, {fetchImpl: async (url, options) => {
    if (url.endsWith('versions.json')) {
      await rename(target, prior);
      await mkdir(target); // Only the final publication rename will fail.
    }
    return fetchNext(url, options);
  }});
  assert.equal(failure.status, 'failed');
  assert.deepEqual(failure.lastGood, first.lastGood);
  await rm(target, {recursive:true});
  await rename(prior, target);
  assert.equal(JSON.parse(await read('pending.json')).bundleVersion, '16.25.1');
  for (const dryRun of [true, false]) {
    const retry = await run(next, {dryRun});
    assert.equal(retry.status, 'new-version');
    assert.deepEqual(retry.previous, first.lastGood);
    assert.deepEqual(retry.changes.items.changed, ['DA_I']);
  }
  assert.equal((await run(next)).status, 'unchanged');
  await assert.rejects(read('pending.json'), {code:'ENOENT'});
});

test('미완료 표식까지 손상돼도 오프라인 복구가 미게시 버전을 승인하지 않는다', async t => {
  const {directory, run, read, archives} = await workspace(t);
  const first = await run();
  const baseline = await read();
  const next = fixture('16.25.1');
  next.items.data.DA_I.name = '아직 미게시';
  await run(next);
  await writeFile(join(directory,'last-good.json'), baseline);
  await writeFile(join(directory,'pending.json'), '{broken');
  const preview = await run(next, { dryRun: true });
  assert.equal(preview.status, 'new-version');
  assert.deepEqual(preview.previous, first.lastGood);
  assert.equal(await read('pending.json'), '{broken');
  const offline = await run(next, { fetchImpl: async () => { throw new Error(); } });
  assert.deepEqual(offline.lastGood, first.lastGood);
  assert.equal(offline.local.corrupt, 1);
  assert.equal((await archives()).length, 1);
  await writeFile(join(directory,'last-good.json'), '{}');
  const retry = await run(next);
  assert.equal(retry.status, 'new-version');
  assert.deepEqual(retry.previous, first.lastGood);
  assert.deepEqual(retry.changes.items.changed, ['DA_I']);
  assert.equal((await run(next)).status, 'unchanged');
});

test('정상본과 미완료 표식이 함께 손상되면 게시 여부를 임의 판정하지 않는다', async t => {
  const {directory, run, read} = await workspace(t);
  await run();
  await writeFile(join(directory,'last-good.json'), '{}');
  await writeFile(join(directory,'pending.json'), '{');
  for (const dryRun of [true,false,false]) {
    const result = await run(undefined, { dryRun });
    assert.equal(result.error.code, 'AMBIGUOUS_PUBLICATION');
    assert.equal(await read('pending.json'), '{');
  }
});

test('다른 실행의 잠금은 보존하고 CLI는 URL·버전 재지정 인자를 반사하지 않는다', async t => {
  const { directory, run, read } = await workspace(t);
  await writeFile(join(directory, 'watch.lock'), 'other-run');
  let called = false;
  const result = await run(undefined, { fetchImpl: async () => { called = true; } });
  assert.equal(result.error.code, 'LOCKED');
  assert.equal(called, false);
  assert.equal(await read('watch.lock'), 'other-run');
  const cli = spawnSync(process.execPath, ['scripts/patch-watch.mjs', '--api', 'TEST_ONLY_PRIVATE'], { encoding: 'utf8' });
  assert.equal(cli.status, 2);
  assert.match(cli.stderr, /사용법/);
  assert.doesNotMatch(cli.stderr + cli.stdout, /TEST_ONLY_PRIVATE/);
});
