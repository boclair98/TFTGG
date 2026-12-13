import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const api = 'http://127.0.0.1:8080/api/v1';
async function get(path) {
  const response = await fetch(`${api}${path}`, { signal: AbortSignal.timeout(12_000) });
  assert.equal(response.status, 200, `HTTP ${response.status}: ${path}`);
  return response.json();
}

async function allCompositions(query = '') {
  const initial = await get(`/compositions?page=0&size=100${query}`);
  const items = [...initial.items];
  for (let page = 1; page < initial.totalPages; page++) {
    const next = await get(`/compositions?page=${page}&size=100${query}`);
    items.push(...next.items);
  }
  assert.equal(items.length, initial.totalElements);
  assert.equal(new Set(items.map(item => item.id)).size, items.length);
  return { items, summary: initial.dataSummary };
}

const { items, summary } = await allCompositions();
assert(items.length > 0);
assert.equal(items.reduce((sum, item) => sum + item.sampleBoards, 0), summary.boards);
const orderedByRank = await allCompositions('&sort=placement');
const orderedByTopFour = await allCompositions('&sort=top4');
const filtered = await allCompositions('&minSamples=2');
assert.deepEqual(new Set(orderedByRank.items.map(item => item.id)), new Set(items.map(item => item.id)));
assert(orderedByRank.items.every((item, i, values) => i === 0 || values[i - 1].averagePlacement <= item.averagePlacement));
assert(orderedByTopFour.items.every((item, i, values) => i === 0 || values[i - 1].top4Rate >= item.top4Rate));
assert.deepEqual(filtered.items.map(item => item.id), items.filter(item => item.sampleBoards >= 2).map(item => item.id));

let observedBoards = 0;
for (let start = 0; start < items.length; start += 8) {
  const insights = await Promise.all(items.slice(start, start + 8).map(async source => {
    const detail = await get(`/compositions/${source.id}/insights`);
    assert.equal(detail.composition.id, source.id);
    assert.equal(detail.observedBoards, source.sampleBoards);
    assert.equal(detail.detailCoverage.status, 'complete');
    assert.equal(detail.detailCoverage.missingBoards, 0);
    assert.equal(detail.coverage.representativePopulation, false);
    assert.equal(detail.performanceValidated, false);
    assert.deepEqual(detail.placements.map(item => item.placement), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(detail.placements.reduce((sum, item) => sum + item.boards, 0), detail.observedBoards);
    assert(detail.placements.every(item => item.rate === item.boards / detail.observedBoards));
    assert(Date.parse(detail.observationPeriod.firstPlayedAt) <= Date.parse(detail.observationPeriod.lastPlayedAt));
    assert(!/"(?:matchId|matchRecordId|participantSlot|puuid|summonerId|workspaceId)"/i.test(JSON.stringify(detail)));
    for (const unit of detail.units) {
      const { knownInstances, missingInstances, emptyInstances, items: equipment } = unit.equipment;
      assert.equal(knownInstances + missingInstances, unit.sampleInstances);
      assert(emptyInstances <= knownInstances);
      assert.equal(unit.starLevels.reduce((sum, value) => sum + value.instances, 0), unit.sampleInstances);
      assert(equipment.every(item => item.instances <= item.occurrences && item.rate === item.instances / knownInstances));
    }
    return detail.observedBoards;
  }));
  observedBoards += insights.reduce((sum, count) => sum + count, 0);
}
assert.equal(observedBoards, summary.boards);

const report = { status: 'passed', matches: summary.matches, boards: summary.boards, groups: items.length,
  completeDetailedBoards: observedBoards, minimumTwoSampleGroups: filtered.items.length,
  checks: ['all pages and stable filters', 'both placement sorts', 'one-to-one board detail', 'equipment and star denominators', 'no raw player or match identifiers'] };
await mkdir('.local', { recursive: true });
await writeFile('.local/composition-insights-verification.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
