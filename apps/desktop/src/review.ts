import { createInventory, TFT, type Inventory } from '../electron/ow-input.mjs';
import library from './guide-library.json';
import { practiceRecipes } from './practice-recipes';
import { compareCandidates, rosterMatches } from './roster';

export const champions = new Map(library.catalog.champions.map(entry => [entry.id, entry]));
export const items = new Map(library.catalog.items.map(entry => [entry.id, entry]));
export const nameOf = (id:string) => champions.get(id)?.name ?? items.get(id)?.name ?? '미확인';
export const deckCount = library.decks.length;
export const set = library.catalog.setNumber;
export const collected = new Date(library.asOf).toLocaleDateString('ko-KR', { timeZone:'Asia/Seoul' });

export function compareInventory(input:Inventory) {
  const counts = new Map<string, number>();
  const loose = input.loose ?? [];
  const gear = new Set(loose.filter(id => items.has(id) && !id.startsWith('DA_Component_')));
  let unknown = loose.filter(id => !items.has(id)).length;
  for (const unit of [...input.board, ...input.bench ?? []]) {
    if (!champions.has(unit.id)) { unknown++; continue; }
    counts.set(unit.id, (counts.get(unit.id) ?? 0) + 1);
    for (const id of unit.items) {
      if (!items.has(id)) unknown++;
      else if (!id.startsWith('DA_Component_')) gear.add(id);
    }
  }
  const recipes = new Map(practiceRecipes(library.catalog, loose).filter(r => !r.missing.length)
    .map(r => [r.itemId, r.components]));
  const candidates = library.decks.map(deck => {
    const candidate = rosterMatches(deck, counts);
    const observed = new Set(deck.equipment.map(e => e.item));
    candidate.matchingItemIds = [...gear].filter(id => observed.has(id));
    candidate.craftableItemIds = [...recipes.keys()].filter(id => observed.has(id));
    return candidate;
  }).filter(c => c.matchedIds.length || c.matchingItemIds.length || c.craftableItemIds.length)
    .sort(compareCandidates);
  return { unknown, candidates, recipes };
}
export type Match = ReturnType<typeof compareInventory>['candidates'][number];
export function leads(match: Match) {
  const deck = match.composition;
  return [...new Set([...deck.equipment.map(e => e.champion), ...deck.unitIds])].slice(0,2);
}

// Fixed synthetic inputs only. No live feed, file import or manual match editing.
function sample(board:string[], bench:string[], parts:string[], equipped:Record<string,string> = {}) {
  const store = createInventory();
  const packet = (feature:string, key:string, value:unknown) =>
    store.accept({gameId:TFT, category:feature, feature, key, value:JSON.stringify(value)});
  const slots = (names:string[]) => Object.fromEntries(names.map((name,i) =>
    ['cell_' + (i+1), {name:'DA_' + name + '19', level: i === 0 ? '2' : '1', item_1:equipped[name] ?? ''}]));
  packet('summoner_info','player_info',{gameName:'Example',tagLine:'KR1'});
  packet('board','board_pieces',slots(board));
  packet('bench','bench_pieces',slots(bench));
  packet('bench','item_bench',[{summoner:'Example',tag_line:'KR1',bench_items:parts.map(name =>
    ({name:'DA_Component_' + name,count:1}))}]);
  return store.snapshot()!;
}
export const scenes = [
  {label:'초반', data:sample(['Gnar','Olaf','Graves'],['Pyke'],['RecurveBow','NeedlesslyLargeRod'])},
  {label:'중반', data:sample(['Galio','Lucian','Thresh','Jhin'],['Nasus'],['BFSword','SparringGloves'])},
  {label:'후반', data:sample(['Galio','Lucian','Jinx','Braum','Shyvana','Mel'],['Annie'],['ChainVest','NegatronCloak'],{Jinx:'DA_InfinityEdge'})},
  {label:'종료', data:sample(['Galio','Lucian','Jinx','Braum','Shyvana','Mel','Annie','Yuumi'],[],[],{
    Jinx:'DA_InfinityEdge',Shyvana:'DA_GargoyleStoneplate'})}
];
