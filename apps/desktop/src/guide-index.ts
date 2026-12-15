import library from './guide-library.json';
import { PRACTICE_COMPONENT_IDS, practiceRecipes } from './practice-recipes';
import { guideSteps } from './example-placement';
import { gateFor, guideRelease, rosterGates, rosterGroups } from './set19-guide';

export type Guide = typeof library.decks[number];
export const champions = new Map(library.catalog.champions.map(entry => [entry.id, entry]));
export const items = new Map(library.catalog.items.map(entry => [entry.id, entry]));
export const recipes = new Map(practiceRecipes(library.catalog, []).map(r => [r.itemId, r.components]));
export const name = (id:string) => id==='DA_AkaliKDA19' ? '아칼리 (K/DA)' :
  id==='DA_Akali_TrueDamage19' ? '아칼리 (True Damage)' : champions.get(id)!.name;
export const partIds = PRACTICE_COMPONENT_IDS.filter(id => items.has(id));
export const normalize = (s:string) => s.toLowerCase().replace(/\s/g, '');
const initials = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
export function matchesTerm(text:string, term:string) {
  const value = normalize(text);
  if (value.includes(term)) return true;
  if (!/^[ㄱ-ㅎ]+$/.test(term)) return false;
  return value.replace(/[가-힣]/g, syllable =>
    initials[Math.floor((syllable.charCodeAt(0) - 0xac00) / 588)]
  ).includes(term);
}

export function orderedGear(deck:Guide) {
  // Present finished items before loose components. Preserve sample order within each group.
  return [...deck.equipment].sort((a,b) => Number(a.item.startsWith('DA_Component_')) - Number(b.item.startsWith('DA_Component_')));
}

function indexGuide(deck:Guide) {
  const gear = orderedGear(deck);
  const leads = [...new Set([...gear.map(e => e.champion), ...deck.unitIds])].slice(0, 2);
  const title = leads.map(name).join(' · ');
  const steps = guideSteps(deck.unitIds, champions);
  const supported = library.catalog.releaseId === guideRelease;
  const gates = supported ? rosterGates(deck.unitIds) : [];
  const groups = supported ? rosterGroups(deck.unitIds) : [];
  const firstFour = steps.slice(0,4);
  const openingItem = gear.find(e=>recipes.has(e.item) && firstFour.some(u=>u.characterId === e.champion));
  // A low-cost practice board, not a prediction about the shop or the player's odds.
  const easyStart = supported && steps.length >= 6 && steps.length <= 9 && new Set(deck.unitIds).size === steps.length &&
    firstFour.every(u=>!gateFor(u.characterId) && [1,2].includes(champions.get(u.characterId)?.cost ?? 0)) &&
    firstFour.some(u=>u.cell! < 14) && firstFour.some(u=>u.cell! >= 14) ? openingItem : undefined;
  const topFour = deck.finishes.slice(0,4).reduce((sum,n) => sum + n, 0);
  const average = deck.finishes.reduce((sum,n,i) => sum + n * (i+1), 0) / deck.sampleBoards;
  const terms = normalize([...deck.unitIds.map(name), ...groups.map(g=>g.label), ...gear.map(e => items.get(e.item)!.name)].join('|'));
  const lineup = steps.map(step => {
    const id = step.characterId;
    // Observations are grouped by champion, never by copy or simultaneous loadout.
    const unique = deck.unitIds.indexOf(id) === deck.unitIds.lastIndexOf(id);
    const levels = deck.stars.filter(e=>e.champion === id).sort((a,b)=>b.instances-a.instances);
    const typical = unique && levels[0]?.instances > (levels[1]?.instances ?? 0) ? levels[0] : null;
    return {
      id, typical,
      equipment: unique ? gear.filter(e=>e.champion === id && !e.item.startsWith('DA_Component_')) : [],
    };
  }).sort((a,b) => {
    const priority = (id:string) => {
      const index = gear.findIndex(entry=>entry.champion === id);
      return index < 0 ? Infinity : index;
    };
    return priority(a.id) === priority(b.id) ? 0 : priority(a.id)-priority(b.id);
  });
  return {deck, title, leads, gear, steps, easyStart, topFour, average, terms, lineup, groups, gates, supported};
}

export const guides = library.decks.map(indexGuide);
export type GuideInfo = typeof guides[number];
export type GuideFocus = {champion:string; item?:string; opening?:boolean};

// Each lesson must have an observed wearer on the opening board and a known recipe.
const lessons = [
  {title:'앞줄을 단단하게', trait:'K/DA', champion:'DA_Gragas19', item:'DA_GargoyleStoneplate', color:'0'},
  {title:'뒤에서 집중 공격', trait:'HEARTSTEEL', champion:'DA_Ezreal19', item:'DA_Deathblade', color:'1'},
];
export const starts = lessons.flatMap(lesson=>{
  const match = guides.flatMap(guide=>{
    if (!guide.easyStart || !guide.groups.some(g=>g.label===lesson.trait && g.count>=3) ||
      !guide.steps.slice(0,4).some(u=>u.characterId===lesson.champion)) return [];
    const pair = guide.gear.find(e=>e.item===lesson.item && e.champion===lesson.champion && recipes.has(e.item));
    return pair ? [{...lesson,guide,count:pair.count}] : [];
  }).sort((a,b)=>b.count-a.count || b.guide.deck.sampleBoards-a.guide.deck.sampleBoards);
  return match.slice(0,1);
});

export function guideTitle(guide:GuideInfo) {
  const main = guide.groups[0];
  return starts.find(s=>s.guide.deck.id===guide.deck.id)?.title ??
    (main?.count >= 3 ? main.label+' '+name(guide.leads[0]) : guide.title);
}

// Match statistics describe individual items. Thief's Gloves occupies all slots.
export function overheadGear(unit:GuideInfo['lineup'][number], focus?:GuideFocus) {
  const preferred = focus?.champion === unit.id && focus.item;
  const all = preferred ? [...unit.equipment].sort((a,b)=>Number(b.item===preferred)-Number(a.item===preferred)) : unit.equipment;
  const gloves = (item:string)=>item.includes('ThiefsGloves');
  return all[0] && gloves(all[0].item) ? all.slice(0,1) : all.filter(e=>!gloves(e.item)).slice(0,3);
}

export function itemExample(guide:GuideInfo, part:string, result = '') {
  if (result) return guide.gear.find(e=>e.item === result);
  return guide.gear.find(e => {
    const pair = recipes.get(e.item);
    return pair && (!part || pair.includes(part));
  }) ?? (!part ? guide.gear[0] : undefined);
}

export function searchFocus(guide:GuideInfo, query:string, part:string, result:string):GuideFocus|undefined {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length && !part) return;
  const exact = (text:string)=>normalize(text) === normalize(query) || words.includes(normalize(text));
  const champion = guide.deck.unitIds.find(id=>exact(name(id))) ??
    guide.deck.unitIds.find(id=>words.some(word=>matchesTerm(name(id),word)));
  const candidates = guide.gear.filter(e=> (!part || recipes.get(e.item)?.includes(part)) && (!result || e.item === result));
  const itemWords = words.filter(word=>!guide.deck.unitIds.some(id=>matchesTerm(name(id),word)));
  const matching = candidates.filter(e=>{
    const label = items.get(e.item)!.name;
    return exact(label) || (itemWords.length && itemWords.every(word=>matchesTerm(label,word)));
  });
  const match = matching.find(e=>e.champion === champion) ?? matching[0];
  if (match) return match;
  if (champion) {
    const gear = candidates.find(e=>e.champion === champion);
    if (gear) return gear;
    if (!part) return {champion};
  }
  if (part) return candidates[0];
}

// Each copy can fill one slot only, even in lineups with repeated champions.
export function lineupChange(current:Guide, next:Guide) {
  const out = [...current.unitIds];
  const add:string[] = [];
  for (const id of next.unitIds) {
    const slot = out.indexOf(id);
    if (slot === -1) add.push(id);
    else out.splice(slot,1);
  }
  return {out, add, swap:out.length===1 && add.length===1, common:current.unitIds.length-out.length};
}

export function similarGuides(current:Guide) {
  return guides.filter(g=>g.deck.id !== current.id)
    .map(guide=>({guide,...lineupChange(current,guide.deck)}))
    .filter(g=>g.common >= 4 && g.add.length + g.out.length > 0 && Math.max(g.add.length,g.out.length) <= 3)
    .sort((a,b)=>Number(b.swap)-Number(a.swap) || b.common-a.common || a.add.length-b.add.length || b.guide.deck.sampleBoards-a.guide.deck.sampleBoards)
    .slice(0,2);
}
