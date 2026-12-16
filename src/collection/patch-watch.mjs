import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, rename, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const origin = 'https://ddragon.leagueoflegends.com';
const locale = 'ko_KR';
const pinned = Object.freeze({ bundleVersion: '16.24.1', setNumber: 19, locale, platform: 'kr', queueId: 1100 });
const releaseId = `tft-set-${pinned.setNumber}-${pinned.bundleVersion}-${locale}`;
const types = {
  champions: 'tft-champion', items: 'tft-item', traits: 'tft-trait', augments: 'tft-augment',
  stages: 'tft-stage-round-data', unlockables: 'tft-unlockable',
};
const catalogs = ['champions', 'items', 'traits', 'augments'];
const iconStates = ['Default', 'Active', 'Neutral', 'Victory', 'Defeat', 'Draw'];
const maxBytes = 2 * 1024 * 1024;
const versionPattern = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const validVersion = value => typeof value === 'string' && versionPattern.test(value);
const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && !!value.trim();
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_+-]{0,127}$/.test(value);
const positive = value => Number.isSafeInteger(value) && value > 0;
const exact = (value, keys) => record(value) && Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));

// Only these local codes, resource names and numeric HTTP statuses can reach the log.
class WatchError extends Error {
  constructor(code, resource, status) {
    super(code);
    this.detail = { code, resource, status };
  }
}

function check(condition, resource, code = 'INVALID_STRUCTURE') {
  if (!condition) throw new WatchError(code, resource);
}

function compareVersions(a, b) {
  const left = a.split('.').map(Number), right = b.split('.').map(Number);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

function latestVersion(versions) {
  // The official list ends in historical lolpatch_* aliases. Never use one in a CDN URL.
  check(Array.isArray(versions) && validVersion(versions[0]) && new Set(versions).size === versions.length &&
    versions.every(v => validVersion(v) ? compareVersions(v, versions[0]) <= 0 :
      typeof v === 'string' && /^lolpatch_\d+\.\d+$/.test(v)), 'versions');
  return versions[0];
}

function compareVersionsList(previous, versions) {
  if (!previous) return null;
  const before = new Set(previous.versions), after = new Set(versions);
  return {
    added: versions.filter(v => !before.has(v)),
    removed: previous.versions.filter(v => !after.has(v)),
    changed: versions.length !== previous.versions.length || versions.some((v, i) => v !== previous.versions[i]),
  };
}

async function getJson(fetchImpl, path, kind) {
  try {
    const response = await fetchImpl(origin + path, {
      method: 'GET', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15_000),
    });
    if (response.status !== 200 || response.redirected) {
      await response.body?.cancel();
      throw new WatchError('HTTP', kind, Number.isInteger(response.status) ? response.status : undefined);
    }
    if (!response.body || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
      await response.body?.cancel();
      throw new WatchError('NOT_JSON', kind);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      check(size <= maxBytes, kind, 'TOO_LARGE');
      chunks.push(chunk);
    }
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    } catch { throw new WatchError('INVALID_JSON', kind); }
  } catch (error) {
    if (error instanceof WatchError) throw error;
    throw new WatchError('NETWORK', kind);
  }
}

function entries(value, kind) {
  check(record(value) && Object.keys(value).length > 0, kind);
  return Object.entries(value);
}

function image(value, kind) {
  const file = name => typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9_+-]{0,159}\.png$/.test(name);
  const champion = kind === 'champions';
  check(exact(value, champion ? ['full', 'group', 'icon'] : ['full', 'group']) &&
    value.group === types[kind] && file(value.full) && (!champion || file(value.icon)), kind);
}

function validateCatalog(kind, data) {
  const fields = ['id', 'name', 'image'];
  if (kind === 'champions') fields.push('cost', 'tier');
  if (kind === 'augments') fields.push('description');
  for (const [key, row] of entries(data, kind)) {
    check(id(key) && exact(row, fields) && row.id === key && text(row.name), kind);
    image(row.image, kind);
    if (kind === 'champions') check(positive(row.cost) && positive(row.tier), kind);
    if (kind === 'augments') check(text(row.description), kind);
  }
}

function validateStages(data) {
  const kind = 'stages';
  const numbered = value => entries(value, kind).map(([number, row], index) => {
    check(number === String(index + 1), kind);
    return row;
  });
  check(Object.keys(data).some(mode => /^Standard[1-9]\d*$/.test(mode)), kind);
  for (const [mode, layout] of entries(data, kind)) {
    check(id(mode) && exact(layout, ['stages', 'icons']), kind);
    for (const [name, states] of entries(layout.icons, kind)) {
      check(id(name) && exact(states, iconStates), kind);
      for (const state of Object.values(states)) {
        check(exact(state, ['image']), kind);
        image(state.image, kind);
      }
    }
    for (const stage of numbered(layout.stages)) {
      check(exact(stage, ['rounds']), kind);
      for (const round of numbered(stage.rounds)) {
        check(exact(round, ['name']) && id(round.name), kind);
        check(Object.hasOwn(layout.icons, round.name), kind, 'MISSING_ROUND_ICON');
      }
    }
  }
}

function validateUnlockables(data, champions) {
  const kind = 'unlockables';
  for (const [key, row] of entries(data, kind)) {
    check(Object.hasOwn(champions, key), kind, 'MISSING_CHAMPION');
    check(exact(row, ['requiredPlayerLevel', 'requiresPostCombatUnlock', 'fieldInCombat', 'conditions']) &&
      Number.isSafeInteger(row.requiredPlayerLevel) && row.requiredPlayerLevel >= 0 &&
      typeof row.requiresPostCombatUnlock === 'boolean' && typeof row.fieldInCombat === 'boolean' &&
      Array.isArray(row.conditions) && row.conditions.length, kind);
    const seen = new Set();
    for (const condition of row.conditions) {
      // Condition names are not champion IDs (e.g. Seraphine19_Indie).
      check(exact(condition, ['name', 'description', 'requiredValue']) && id(condition.name) &&
        !seen.has(condition.name) && text(condition.description) && positive(condition.requiredValue), kind);
      seen.add(condition.name);
    }
  }
}

export function validatePatch(resources, bundleVersion) {
  check(validVersion(bundleVersion) && exact(resources, Object.keys(types)), 'snapshot');
  for (const [kind, type] of Object.entries(types)) {
    const resource = resources[kind];
    check(exact(resource, ['type', 'version', 'data']) && resource.type === type &&
      resource.version === bundleVersion && record(resource.data), kind);
    if (kind === 'stages') validateStages(resource.data);
    else if (kind === 'unlockables') validateUnlockables(resource.data, resources.champions.data);
    else validateCatalog(kind, resource.data);
  }
}

function canonical(value) {
  return JSON.stringify(value, (_, part) => record(part)
    ? Object.fromEntries(Object.keys(part).sort().map(key => [key, part[key]])) : part);
}

function diff(before, after) {
  return {
    added: Object.keys(after).filter(key => !Object.hasOwn(before, key)).sort(),
    removed: Object.keys(before).filter(key => !Object.hasOwn(after, key)).sort(),
    changed: Object.keys(after).filter(key => Object.hasOwn(before, key) &&
      canonical(before[key]) !== canonical(after[key])).sort(),
  };
}

function stageEntries(data) {
  const rows = {};
  for (const [mode, layout] of Object.entries(data)) {
    for (const [stage, value] of Object.entries(layout.stages)) {
      for (const [round, entry] of Object.entries(value.rounds)) rows[`${mode}/${stage}-${round}`] = entry;
    }
    for (const [name, states] of Object.entries(layout.icons)) rows[`${mode}/icons/${name}`] = states;
  }
  return rows;
}

function changes(previous, resources) {
  if (!previous) return null;
  return Object.fromEntries(Object.keys(types).map(kind => {
    const rows = source => kind === 'stages' ? stageEntries(source.stages.data) : source[kind].data;
    return [kind, diff(rows(previous.resources), rows(resources))];
  }));
}

function counts(resources) {
  const modes = Object.entries(resources.stages.data);
  const unlocks = Object.values(resources.unlockables.data);
  return {
    ...Object.fromEntries(catalogs.map(kind => [kind, Object.keys(resources[kind].data).length])),
    stages: Object.fromEntries(modes.map(([mode, { stages, icons }]) => [mode, {
      stages: Object.keys(stages).length, icons: Object.keys(icons).length,
      rounds: Object.values(stages).reduce((n, stage) => n + Object.keys(stage.rounds).length, 0),
    }])),
    unlockables: unlocks.length, conditions: unlocks.reduce((n, u) => n + u.conditions.length, 0),
  };
}

function compareArtwork(art, resources) {
  const files = new Map(catalogs.map(kind => [types[kind], new Set()]));
  for (const [, version, group, file] of art.matchAll(/"\/tft-art\/([\d.]+)\/([\w-]+)\/([\w+-]+\.png)"/g)) {
    if (version === pinned.bundleVersion) files.get(group)?.add(file);
  }
  return Object.fromEntries(catalogs.map(kind => {
    const bundled = files.get(types[kind]);
    check(bundled.size, 'embedded');
    const candidate = new Set(Object.values(resources[kind].data).flatMap(({ image }) =>
      kind === 'champions' ? [image.icon, image.full] : [image.full]));
    return [kind, {
      missingFromBundle: [...candidate].filter(file => !bundled.has(file)).sort(),
      onlyInBundle: [...bundled].filter(file => !candidate.has(file)).sort(),
    }];
  }));
}

function guideIndex(kind, rows) {
  check(Array.isArray(rows) && rows.length, 'embedded');
  const values = new Map();
  for (const row of rows) {
    check(id(row.id) && text(row.name) && !values.has(row.id) &&
      (kind !== 'champions' || positive(row.cost)), 'embedded');
    values.set(row.id, { name: row.name, cost: row.cost });
  }
  return Object.fromEntries(values);
}

// A published bundle can change under the same version. Compare the actual shipped
// guide and image manifest too, even when there is no earlier watcher snapshot.
async function compareEmbedded(resources) {
  const src = join(root, 'apps', 'desktop', 'src');
  try {
    const [json, art] = await Promise.all([
      readFile(join(src, 'guide-library.json'), 'utf8'), readFile(join(src, 'tft-art.generated.ts'), 'utf8'),
    ]);
    const { catalog, decks } = JSON.parse(json);
    check(catalog.releaseId === releaseId && catalog.setNumber === pinned.setNumber &&
      catalog.bundleVersion === pinned.bundleVersion && catalog.locale === locale &&
      art.includes(releaseId) && Array.isArray(decks) && decks.length, 'embedded');
    const champions = guideIndex('champions', catalog.champions), items = guideIndex('items', catalog.items);
    const missingChampions = new Set(), missingItems = new Set();
    let affectedDecks = 0, boards = 0;
    for (const deck of decks) {
      check(Array.isArray(deck.unitIds) && deck.unitIds.length && positive(deck.sampleBoards) &&
        Array.isArray(deck.equipment) && Array.isArray(deck.stars), 'embedded');
      boards += deck.sampleBoards;
      let affected = false;
      for (const unit of deck.unitIds) {
        check(id(unit) && Object.hasOwn(champions, unit), 'embedded');
        if (!Object.hasOwn(resources.champions.data, unit)) { missingChampions.add(unit); affected = true; }
      }
      for (const star of deck.stars) check(deck.unitIds.includes(star.champion), 'embedded');
      for (const { champion, item } of deck.equipment) {
        check(deck.unitIds.includes(champion) && id(item) && Object.hasOwn(items, item), 'embedded');
        if (!Object.hasOwn(resources.items.data, item)) { missingItems.add(item); affected = true; }
      }
      if (affected) affectedDecks++;
    }
    return {
      releaseId, decks: decks.length, boards,
      versionChanged: resources.champions.version !== pinned.bundleVersion,
      hasPinnedStandard: Object.hasOwn(resources.stages.data, `Standard${pinned.setNumber}`),
      champions: diff(champions, guideIndex('champions', Object.values(resources.champions.data))),
      items: diff(items, guideIndex('items', Object.values(resources.items.data))),
      affectedDecks, missingChampions: [...missingChampions].sort(), missingItems: [...missingItems].sort(),
      artwork: compareArtwork(art, resources),
    };
  } catch { throw new WatchError('INVALID_EMBEDDED', 'embedded'); }
}

const checksum = data => createHash('sha256').update(canonical(data)).digest('hex');
const archivePattern = /^(\d+\.\d+\.\d+)-(\d{13})-([a-f0-9]{64})\.json$/;
const archiveName = entry => `${entry.bundleVersion}-${Date.parse(entry.observedAt)}-${entry.sha256}.json`;
const lastGood = 'last-good.json';
const pending = 'pending.json';

async function writeAtomic(file, data) {
  const temp = `${file}.${randomUUID()}.tmp`;
  const handle = await open(temp, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(`${JSON.stringify(data)}\n`);
      await handle.sync();
    } finally { await handle.close(); }
    await rename(temp, file);
  } finally { await unlink(temp).catch(() => {}); }
}

async function stat(file) {
  try { return await lstat(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function folder(path, dryRun) {
  if (!dryRun) await mkdir(path, { recursive: true });
  const info = await stat(path);
  if (info) check(info.isDirectory(), 'storage', 'UNSAFE_DIRECTORY');
  return !!info;
}

async function readSnapshot(store, name) {
  const file = join(store.directory, name);
  const info = await stat(file);
  if (!info) return null;
  check(info.isFile(), 'storage', 'UNSAFE_FILE');
  const raw = info.size <= maxBytes * 8 ? await readFile(file, 'utf8') : null;
  try {
    const snapshot = JSON.parse(raw);
    check(exact(snapshot, ['schemaVersion', 'bundleVersion', 'locale', 'observedAt', 'versions', 'resources', 'sha256']) &&
      snapshot.schemaVersion === 1 && snapshot.locale === locale && latestVersion(snapshot.versions) === snapshot.bundleVersion &&
      typeof snapshot.observedAt === 'string' && new Date(snapshot.observedAt).toISOString() === snapshot.observedAt, 'snapshot');
    const { sha256, ...data } = snapshot;
    validatePatch(data.resources, data.bundleVersion);
    check(sha256 === checksum(data) && archivePattern.test(archiveName(snapshot)) &&
      (name === lastGood || name === pending || name === archiveName(snapshot)), 'snapshot');
    return snapshot;
  } catch {
    if (!store.dryRun) await rename(file, join(store.quarantine, `${randomUUID()}.corrupt`));
    store.health.corrupt++;
    return null;
  }
}

// Keep two independent copies of the newest observation. Never rely on an
// unchecked pointer, or select a file just because it was recently touched.
async function recover(store) {
  const current = await readSnapshot(store, lastGood);
  // Renaming pending to last-good is the commit point. If interrupted before
  // that rename, its backup must not become the baseline for the next delta.
  const pendingExists = await stat(join(store.directory, pending));
  // Without either a valid baseline or a readable marker it is impossible to
  // distinguish a committed backup from an unpublished one. Keep both for review.
  const interrupted = pendingExists && await readSnapshot(current ? store : { ...store, dryRun: true }, pending);
  check(!pendingExists || current || interrupted, 'storage', 'AMBIGUOUS_PUBLICATION');
  const unpublished = interrupted && archiveName(interrupted);
  if (unpublished && !store.dryRun) {
    const backup = join(store.directory, unpublished);
    if (await stat(backup)) {
      await rename(backup, join(store.quarantine, `${randomUUID()}.interrupted`));
    }
    await unlink(join(store.directory, pending));
  }
  const archives = (await readdir(store.directory)).filter(name => name !== unpublished).map(name => name.match(archivePattern))
    .filter(match => match && validVersion(match[1]))
    .sort((a, b) => compareVersions(b[1], a[1]) || Number(b[2]) - Number(a[2]));
  let archived;
  for (const [name] of archives) {
    const candidate = await readSnapshot(store, name);
    if (!candidate) continue;
    // A valid last-good is authoritative even if pending was damaged or lost.
    // Remove orphaned newer copies so they cannot win a future recovery.
    if (current && candidate.sha256 !== current.sha256 &&
        (compareVersions(candidate.bundleVersion, current.bundleVersion) ||
          Date.parse(candidate.observedAt) - Date.parse(current.observedAt)) >= 0) {
      if (!store.dryRun) await rename(join(store.directory, name), join(store.quarantine, `${randomUUID()}.interrupted`));
      continue;
    }
    archived = candidate;
    break;
  }
  const good = current ?? archived;
  if (good && current?.sha256 !== archived?.sha256 && !store.dryRun) {
    const target = good === current ? archiveName(good) : lastGood;
    await writeAtomic(join(store.directory, target), good);
    store.health.restored = true;
  }
  return good;
}

function summary(snapshot) {
  if (!snapshot) return null;
  const { bundleVersion, observedAt, sha256 } = snapshot;
  return { bundleVersion, observedAt, sha256 };
}

export async function watchPatch({ directory = join(root, '.data', 'patch-watch'), fetchImpl = fetch, dryRun = false } = {}) {
  const store = { directory, dryRun, quarantine: join(directory, 'quarantine'), health: { corrupt: 0, restored: false } };
  const report = {
    checkedAt: new Date().toISOString(), source: 'Riot Data Dragon', pinned, dryRun,
    autoApply: false, livePatchVerified: false, manualReviewRequired: true, local: store.health,
    latestVersion: null, previous: null,
  };
  const lock = join(directory, 'watch.lock');
  let locked = false, canRecordFailure = false;
  try {
    const exists = await folder(dirname(directory), dryRun) && await folder(directory, dryRun);
    if (!dryRun) {
      let handle;
      try { handle = await open(lock, 'wx', 0o600); }
      catch (error) {
        if (error.code === 'EEXIST') throw new WatchError('LOCKED', 'storage');
        throw error;
      }
      locked = true;
      await handle.close();
      canRecordFailure = await folder(store.quarantine, false);
    }
    const previous = exists ? await recover(store) : null;
    report.previous = summary(previous);
    const versions = await getJson(fetchImpl, '/api/versions.json', 'versions');
    const version = latestVersion(versions);
    report.latestVersion = version;
    check(compareVersions(version, pinned.bundleVersion) >= 0 &&
      (!previous || compareVersions(version, previous.bundleVersion) >= 0), 'versions', 'VERSION_ROLLBACK');
    const resources = {};
    for (const [kind, type] of Object.entries(types)) {
      const filename = kind === 'augments' ? 'tft-augments' : type;
      resources[kind] = await getJson(fetchImpl, `/cdn/${version}/data/${locale}/${filename}.json`, kind);
    }
    validatePatch(resources, version);
    const embedded = await compareEmbedded(resources);
    const delta = changes(previous, resources);
    const versionListChanges = compareVersionsList(previous, versions);
    let status = 'unchanged';
    if (!previous) status = 'first-observation';
    else if (previous.bundleVersion !== version) status = 'new-version';
    else if (Object.values(delta).some(group => Object.values(group).some(list => list.length))) status = 'same-version-change';
    else if (versionListChanges.changed) status = 'version-list-change';
    let saved = previous;
    if (status !== 'unchanged' && !dryRun) {
      const observedAt = new Date(Math.max(Date.now(), previous ? Date.parse(previous.observedAt) + 1 : 0)).toISOString();
      const data = { schemaVersion: 1, bundleVersion: version, locale, observedAt, versions, resources };
      saved = { ...data, sha256: checksum(data) };
      await writeAtomic(join(directory, pending), saved);
      await writeAtomic(join(directory, archiveName(saved)), saved);
      await rename(join(directory, pending), join(directory, lastGood));
    }
    return {
      ...report, status, lastGood: summary(saved), counts: counts(resources), versionListChanges, changes: delta, embedded,
      review: [
        'KR 랭크 실제 패치·세트와 경기 표본을 확인하고 기존 자료와 분리하세요.',
        '빠진 참조와 그림, 팀 코드, 특성 관계, 아이템 조합, 증강 설명을 대조하세요.',
        '스테이지·라운드와 해금 조건·레벨·전투 시점을 검수한 후 별도 릴리스로 반영하세요.',
      ],
    };
  } catch (error) {
    const failure = {
      ...report, status: 'failed', lastGood: report.previous,
      error: error instanceof WatchError ? error.detail : { code: 'STORAGE', resource: 'storage' },
    };
    if (canRecordFailure) {
      try {
        await writeAtomic(join(store.quarantine, `${randomUUID()}.json`), failure);
        failure.failureRecorded = true;
      } catch { failure.failureRecorded = false; }
    }
    return failure;
  } finally {
    if (locked) await unlink(lock).catch(() => { store.health.lockCleanupFailed = true; });
  }
}
