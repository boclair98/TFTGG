import { guides, recipes } from './guide-index';
import { rosterMatches, compareCandidates } from './roster';
import { completionFit, partnerScores } from './roster-recommendations';

const pivotGuides = guides.filter(guide => guide.steps.length >= 6);
export const pivotChampions = new Set(pivotGuides.flatMap(guide => guide.deck.unitIds));
export const pivotItems = new Set(pivotGuides.flatMap(guide => guide.gear.map(entry => entry.item)));

export type Pair = typeof guides[number]['gear'][number];

// Count observed wearers, not every champion who happened to be on the same board.
function rankPairs() {
  const totals = new Map<string, Pair>();
  for (const guide of pivotGuides) {
    for (const { champion, item, count } of guide.gear) {
      if (item.startsWith('DA_Component_')) continue;
      const key = `${champion}:${item}`;
      const previous = totals.get(key);
      if (previous) previous.count += count;
      else totals.set(key, { champion, item, count });
    }
  }
  return [...totals.values()].sort((a, b) => b.count - a.count);
}

const pairs = rankPairs();

// Offer distinct first results without changing the ranking of a user's actual query.
export function starterPairs() {
  const starters: Pair[] = [];
  const decks = new Set<string>();
  for (const pair of pairs) {
    if (!recipes.has(pair.item) || starters.some(p => p.champion === pair.champion || p.item === pair.item)) continue;
    const first = pivotOptions('', [pair.champion], '', '', [pair.item])[0];
    if (!first || !first.retainedWearers || decks.has(first.guide.deck.id)) continue;
    decks.add(first.guide.deck.id);
    starters.push(pair);
    if (starters.length === 3) break;
  }
  return starters;
}

export function observedPairs(champion: string, item: string) {
  if (champion) return pairs.filter(pair => pair.champion === champion && recipes.has(pair.item)).slice(0, 3);
  if (item) return pairs.filter(pair => pair.item === item).slice(0, 3);
  return [];
}

const slots = (entry:Pair)=>entry.item.includes('ThiefsGloves') ? 3 : 1;

// Individual observations are alternatives, not necessarily one simultaneous loadout.
function matchGear(gear:Pair[], matched:string[], owned:string[], crafts:Pair[]) {
  const retained=(entry:Pair)=>Number(matched.includes(entry.champion));
  const groups=[...new Set(owned)].map(item=>gear.filter(e=>e.item===item)
    .sort((a,b)=>retained(b)-retained(a) || b.count-a.count))
    .filter(group=>group.length)
    .sort((a,b)=>slots(a[0])-slots(b[0]) || a.length-b.length || a[0].item.localeCompare(b[0].item));
  // Reserve the recipe first, then fit the least flexible equipment before common items.
  const choices:(Pair|undefined)[]=crafts.length ? crafts : [undefined];
  return choices.map(craft=>{
    const used=new Map<string,number>();
    if (craft) used.set(craft.champion,slots(craft));
    const equipment:Pair[]=[];
    for (const group of groups) {
      if (craft && craft.item===group[0].item) { equipment.push(craft); continue; }
      const entry=group.find(e=>(used.get(e.champion) ?? 0)+slots(e)<=3);
      if (!entry) continue;
      used.set(entry.champion,(used.get(entry.champion) ?? 0)+slots(entry));
      equipment.push(entry);
    }
    const badges=craft ? [craft,...equipment.filter(e=>e!==craft)] : equipment;
    const focus=craft ?? equipment.find(retained) ?? equipment[0];
    return {equipment,focus,badges,retainedWearers:badges.filter(retained).length};
  }).sort((a,b)=>b.equipment.length-a.equipment.length || b.retainedWearers-a.retainedWearers ||
    Number(matched.includes(b.focus?.champion))-Number(matched.includes(a.focus?.champion)))[0];
}

// Each selected copy can be retained once. A recipe is a filter, not an assumed inventory.
export function pivotOptions(current:string, keep:string[], part:string, result:string, owned:string[] = []) {
  const counts = new Map<string,number>();
  for (const id of keep) counts.set(id,(counts.get(id) ?? 0)+1);
  if (!keep.length && !part && !owned.length) return [];
  const scores=partnerScores(keep);
  return pivotGuides.flatMap(guide=>{
    if (guide.deck.id===current) return [];
    const match=rosterMatches(guide.deck,counts);
    if (keep.length && !match.matchedIds.length) return [];
    const gear = guide.gear.filter(e=>part && recipes.get(e.item)?.includes(part) && (!result || e.item===result));
    if (part && !gear.length) return [];
    const {equipment,focus,badges,retainedWearers}=matchGear(guide.gear,match.matchedIds,owned,gear);
    if (owned.length && !equipment.length) return [];
    match.matchingItemIds=equipment.map(e=>e.item);
    const out=[...keep];
    for (const id of match.matchedIds) out.splice(out.indexOf(id),1);
    return [{...match,guide,focus,out,equipment,badges,retainedWearers,learned:completionFit(scores,match.missingIds)}];
  }).sort((a,b)=>b.matchedIds.length-a.matchedIds.length || b.equipment.length-a.equipment.length ||
    b.retainedWearers-a.retainedWearers || Number(!b.missingIds.length)-Number(!a.missingIds.length) ||
    b.learned-a.learned || b.guide.deck.sampleBoards-a.guide.deck.sampleBoards ||
    compareCandidates(a,b)).slice(0,3);
}
