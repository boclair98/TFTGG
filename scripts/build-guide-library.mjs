import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const libraryPath = fileURLToPath(new URL('../apps/desktop/src/guide-library.json',import.meta.url));

export async function buildGuideLibrary({apiBaseUrl='http://127.0.0.1:8080', output=libraryPath, refresh=false}={}) {
async function read(path) {
  const response = await fetch(apiBaseUrl + '/api/v1/' + path, {signal: AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error('공략 자료 조회 실패 ' + response.status);
  return response.json();
}
const catalog = await read('catalog');
assert.equal(catalog.releaseId, 'tft-set-19-16.24.1-ko_KR');
const champions = new Set(catalog.champions.map(c => c.id));
const items = new Set(catalog.items.map(i => i.id));
const fetchPage = page => read('compositions?page=' + page + '&size=100&sort=sample');
const first = await fetchPage(0);
const timestamp = Date.parse(first.dataSummary.lastIngestedAt);
assert(Number.isFinite(timestamp));
let previous = null;
if (refresh) {
  try { previous = JSON.parse(await readFile(output,'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
if (previous && timestamp <= Date.parse(previous.asOf)) return false;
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
if (previous) {
  assert.equal(previous.catalog.releaseId, catalog.releaseId);
  const counts = new Map(rows.map(row=>[row.id,row.sampleBoards]));
  assert(previous.decks.every(deck=>counts.get(deck.id)>=deck.sampleBoards),
    '기존 조합 또는 표본이 빠져 공략 갱신을 보류합니다.');
}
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
const temp = `${output}.${process.pid}.tmp`;
try {
  await writeFile(temp, JSON.stringify(data), {flag:'wx'});
  await rename(temp,output);
} finally { await rm(temp,{force:true}); }
console.log({decks:decks.length, withGear:decks.filter(d=>d.equipment.length).length, asOf:data.asOf});
return true;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) await buildGuideLibrary();
