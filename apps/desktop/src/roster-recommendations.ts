import library from './guide-library.json';
import model from './roster-weights.json';
import { affinity, rosterCounts, topRosters } from './roster-model';
import { champions, guides, guideTitle, matchesTerm, normalize, type GuideInfo } from './guide-index';
import { conflictsWith, fieldSlots, gateFor, guideRelease } from './set19-guide';

export const learned=model.metadata;
export const modelReady=library.catalog.releaseId===guideRelease && learned.release===guideRelease &&
  learned.asOf===library.asOf && learned.version===1;
const rows=modelReady ? topRosters(library.decks) : [];
const reference=rosterCounts(rows);
export const observedBoards=reference.total;
const distinct=(ids:string[])=>[...new Set(ids)];
const signature=(ids:string[])=>distinct(ids).sort().join('|');
const average=(values:number[])=>values.reduce((a,b)=>a+b,0)/values.length;

// Rank *other* champions, never the second copy of a unit. Shop, cost and
// unlock constraints belong to the caller and are not learned from outcomes.
export function partnerScores(owned:string[],pool:Iterable<string>=champions.keys()) {
  const context=distinct(owned).filter(id=>reference.counts.has(id));
  const scores=new Map<string,number>();
  if (!context.length || context.length>9) return scores;
  for (const id of pool) {
    if (owned.includes(id) || conflictsWith(id,owned) || !reference.counts.has(id)) continue;
    if (!context.some(peer=>reference.pairs.get(id)?.has(peer))) continue;
    scores.set(id,affinity(model.network,reference,context,id));
  }
  return scores;
}

export function partners(owned:string[]) {
  return [...partnerScores(owned)].filter(([id])=>!gateFor(id)?.disputed && champions.get(id)!.cost<=5 &&
    rows.some(row=>row.ids.includes(id) && owned.every(peer=>row.ids.includes(peer))))
    .sort((a,b)=>b[1]-a[1]).slice(0,3).map(([id])=>id);
}

// Bounded reranking term. The logits came from balanced negative sampling;
// this value is not calibrated to placement, shop odds, or a win probability.
export function completionFit(scores:Map<string,number>,missing:string[]) {
  return missing.length ? average(distinct(missing).map(id=>{
    const value=scores.get(id);
    return value===undefined?0:1/(1+Math.exp(-value));
  })) : 0;
}

// Without a user-selected core, mask each member in turn and score it
// against OTHER rosters. A single isolated observation cannot endorse itself.
const coherence=new Map<string,number>();
function deckScore(guide:GuideInfo) {
  const ids=distinct(guide.deck.unitIds);
  const key=signature(ids);
  if (!coherence.has(key)) {
    const stats=rosterCounts(rows.filter(row=>signature(row.ids)!==key));
    coherence.set(key,average(ids.map(id=>affinity(model.network,stats,ids.filter(peer=>peer!==id),id))));
  }
  return coherence.get(key)!;
}

export function recommendedDecks(core:string[],query:string) {
  if (!modelReady) return [];
  const terms=query.trim().split(/\s+/).map(normalize);
  const scores=partnerScores(core);
  const explicit=!!query.trim() || !!core.length;
  const ranked=guides.flatMap(guide=>{
    const ids=guide.deck.unitIds;
    if (!guide.supported || ids.length<6 || !core.every(id=>ids.includes(id)) ||
        !terms.every(term=>matchesTerm(guide.terms,term) || matchesTerm(guideTitle(guide),term))) return [];
    const standard=guide.topFour>0 && fieldSlots(guide.steps)<=10 && distinct(ids).length===ids.length &&
      !guide.gates.some(g=>g.disputed) && !ids.some(id=>conflictsWith(id,ids));
    if (!explicit && !standard) return [];
    const additions=distinct(ids).filter(id=>!core.includes(id));
    const learned=core.length && scores.size ? (additions.length?completionFit(scores,additions):1) : deckScore(guide);
    return [{guide,standard,score:learned}];
  }).sort((a,b)=>Number(b.standard)-Number(a.standard) || b.score-a.score || b.guide.topFour-a.guide.topFour);
  if (explicit) return ranked;
  // Keep the first page useful when the strongest rosters vary by just one unit.
  const picks:typeof ranked=[];
  for (const entry of ranked) {
    const ids=entry.guide.deck.unitIds;
    if (picks.some(p=>guideTitle(p.guide)===guideTitle(entry.guide) ||
        ids.filter(id=>p.guide.deck.unitIds.includes(id)).length>=Math.min(ids.length,p.guide.deck.unitIds.length)-2)) continue;
    picks.push(entry);
    if (picks.length===3) break;
  }
  return picks;
}
