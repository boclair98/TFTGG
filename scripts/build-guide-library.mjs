import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

async function read(path) {
  const response = await fetch('http://127.0.0.1:8080/api/v1/' + path, {signal: AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error('공략 자료 조회 실패 ' + response.status);
  return response.json();
}
const catalog = await read('catalog');
assert.equal(catalog.releaseId, 'tft-set-19-16.24.1-ko_KR');
const champions = new Set(catalog.champions.map(c => c.id));
const items = new Set(catalog.items.map(i => i.id));
const fetchPage = page => read('compositions?page=' + page + '&size=100&sort=sample');
const first = await fetchPage(0);
const groups = [...first.items];
for (let page=1; page<first.totalPages; page++) {
  const current = await fetchPage(page);
  assert.deepEqual(current.dataSummary, first.dataSummary);
  assert.equal(current.page, page);
  groups.push(...current.items);
}
assert.equal(groups.length, first.totalElements);
assert.equal(new Set(groups.map(g=>g.id)).size, first.totalElements);
assert.equal(groups.reduce((n,g)=>n+g.sampleBoards,0),first.dataSummary.boards);
const rows = groups.filter(g=>g.setNumber === catalog.setNumber && g.queueId === 1100 && g.platform === 'kr');
assert(rows.length > 0);
const decks = [];
for (let index=0; index<rows.length; index+=5) {
  decks.push(...await Promise.all(rows.slice(index,index+5).map(async row => {
    const {id, unitIds, sampleBoards} = row;
    assert(/^[a-f0-9]{64}$/.test(id));
    assert(unitIds.length && unitIds.length <= 28 && unitIds.every(key=>champions.has(key)));
    const detail = await read('compositions/' + id + '/insights');
    assert.deepEqual(detail.composition, row);
    const finishes = Array(8).fill(0);
    const places = new Set();
    for (const {placement, boards} of detail.placements) {
      assert(Number.isInteger(placement) && placement >= 1 && placement <= 8 && !places.has(placement));
      assert(Number.isSafeInteger(boards) && boards >= 0);
      places.add(placement);
      finishes[placement-1] = boards;
    }
    const sum = list => list.reduce((total, n) => total + n, 0);
    assert(sampleBoards > 0 && sum(finishes) === sampleBoards);
    assert(Math.abs(sum(finishes.map((n,i)=>n*(i+1))) / sampleBoards - row.averagePlacement) < 1e-6);
    assert(Math.abs(sum(finishes.slice(0,4)) / sampleBoards - row.top4Rate) < 1e-6);
    assert(Math.abs(finishes[0] / sampleBoards - row.winRate) < 1e-6);
    const stars = [];
    const equipment = [];
    for (const unit of detail.units) {
      const {knownInstances, items: observations} = unit.equipment;
      assert(unitIds.includes(unit.characterId));
      for (const {starLevel, instances} of unit.starLevels) {
        if (!Number.isSafeInteger(starLevel) || starLevel < 1 || starLevel > 4) continue;
        assert(Number.isSafeInteger(instances) && instances > 0 && instances <= unit.sampleInstances);
        stars.push({champion:unit.characterId, starLevel, instances});
      }
      for(const {idType, itemId, instances} of observations) {
        if(idType !== 'name' || !items.has(itemId)) continue;
        assert(Number.isSafeInteger(instances) && instances > 0 && instances <= knownInstances);
        equipment.push({champion:unit.characterId,item:itemId,count:instances});
      }
    }
    equipment.sort((a,b)=>b.count-a.count || a.item.localeCompare(b.item));
    return {id, unitIds, sampleBoards, equipment, finishes, stars};
  })));
}
assert.deepEqual((await fetchPage(0)).dataSummary, first.dataSummary);
const {releaseId, setNumber, bundleVersion, locale} = catalog;
const entry = ({id,name,imageUrl}) => ({id,name,imageUrl});
const data = {asOf:first.dataSummary.lastIngestedAt, catalog:{releaseId,setNumber,bundleVersion,locale,
  champions:catalog.champions.map(c=>({...entry(c),cost:c.cost})),items:catalog.items.map(entry)}, decks};
await writeFile(new URL('../apps/desktop/src/guide-library.json',import.meta.url), JSON.stringify(data));
console.log({decks:decks.length, withGear:decks.filter(d=>d.equipment.length).length, examples:decks[0].equipment.slice(0,4)});
