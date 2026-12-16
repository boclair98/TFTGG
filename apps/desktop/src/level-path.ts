import { examplePlacement, isFront } from './example-placement';
import { champions, recipes, type GuideFocus } from './guide-index';
import { matchPlan } from './match-plan';
import { partnerScores } from './roster-recommendations';
import { gateFor, guideRelease, memberships, rosterGroups, teamSlots } from './set19-guide';
import library from './guide-library.json';
import type { DeckUnit } from './types';

// Standard19, tft-stage-round-data.json 16.24.1. This describes round types,
// not the player's XP, the start of the shop or a fixed levelling schedule.
export const rounds = Array.from({length:8}, (_,i) => i+1).flatMap(stage =>
  Array.from({length:stage===1 ? 4 : 7}, (_,i)=>{
    const round = i+1;
    const kind = stage===1 ? (round===1?'조우':'도입') :
      round===4 ? '공동 선택' : round===7 ? '몬스터' :
      (stage===2 && round===1) || ([3,4].includes(stage) && round===2) ? '증강 선택' : '전투';
    return {id:`${stage}-${round}`,kind, allowBudget:stage>1 && round!==4};
  }));
export const price = (id:string) => champions.get(id)!.cost;
export const temporary = (u:DeckUnit) => u.instanceId.startsWith('temp:');
const same = (a:DeckUnit,b:DeckUnit) => a.instanceId===b.instanceId;
const except = (units:DeckUnit[],others:DeckUnit[]) => units.filter(u=>!others.some(v=>same(u,v)));
const cheap = [...champions.keys()].filter(id=>price(id)===1 && !gateFor(id));
const tags = new Map([...champions.keys()].map(id=>[id,memberships(id)]));
const shares = (a:string,b:string) => tags.get(a)!.some(t=>tags.get(b)!.includes(t));

// Deliberately conservative *lesson* pacing, not minimum shop levels or odds.
function lessonLevel(id:string, conditional:boolean) {
  const gate=gateFor(id);
  if (gate?.disputed && !conditional) return Infinity;
  const pace:Record<number,number>={1:1,2:3,3:5,4:7,5:8,7:9};
  return Math.max(pace[price(id)] ?? Infinity, gate?.level ?? (gate ? 5 : 1));
}

function substitute(target:string, ids:string[], excluded:string[], scores?:Map<string,number>) {
  const eligible=cheap.filter(id=>!excluded.includes(id) && isFront(id)===isFront(target));
  const score=(id:string)=>Number(shares(id,target))*3+ids.filter(peer=>shares(id,peer)).length;
  return eligible.sort((a,b)=>score(b)-score(a) || (scores?.get(b) ?? -Infinity)-(scores?.get(a) ?? -Infinity))[0];
}

export function levelPath(id:string, preferred?:GuideFocus,conditional=false) {
  const plan=matchPlan(id,preferred);
  if (!plan || library.catalog.releaseId!==guideRelease) return;
  const {units,gear,guide}=plan;
  const goals=units.map(u=>u.characterId);
  const core=gear.find(g=>!isFront(g.champion))?.champion ?? gear[0]?.champion ??
    guide?.leads[0] ?? goals[0];
  const costs=price(core);
  const style=costs<=2 ? '저비용 성장' : costs===3 ? '중반 강화' : '후반 교체';
  const lesson=(unit:DeckUnit)=>lessonLevel(unit.characterId,conditional);
  const ordered=[...units].sort((a,b)=>lesson(a)-lesson(b) ||
    Number(b.characterId===core)-Number(a.characterId===core));
  const boards:DeckUnit[][]=[];
  for (let level=1;level<=10;level++) {
    const before=boards.at(-1) ?? [];
    let free=level;
    // Before the main shop level, show one natural high-cost hit, not a
    // full roll-down for four or five different units a round too early.
    const previewCost=guide && (level===5?3:level===7?4:level===8?5:0);
    const preview=previewCost && ordered.filter(u=>lesson(u)<=level && price(u.characterId)===previewCost)
      .sort((a,b)=>Number(!!gateFor(a.characterId))-Number(!!gateFor(b.characterId)))[0];
    const ready=ordered.filter(u=>lesson(u)<=level && (price(u.characterId)!==previewCost || u===preview))
      .sort((a,b)=>Number(before.some(u=>same(u,b)))-Number(before.some(u=>same(u,a))))
      .filter(u=>{
        const slots=teamSlots(u.characterId);
        if (slots>free) return false;
        free-=slots;
        return true;
      });
    const size=Math.min(ready.length+free,units.length);
    const selected:DeckUnit[]=[];
    // Secure both lines where possible. Keep distinct units ahead of extra copies.
    for (let slot=0;slot<size;slot++) {
      const ids=selected.map(u=>u.characterId);
      const wantFront=slot===1 ? !isFront(ids[0]) : undefined;
      const choices=ready.filter(u=>!selected.some(s=>same(s,u)) &&
        (wantFront===undefined || isFront(u.characterId)===wantFront));
      const target=choices.find(u=>before.some(b=>same(b,u))) ??
        choices.find(u=>!ids.includes(u.characterId)) ?? choices[0];
      if (target) {
        selected.push({...target,cell:null,itemIds:[]});
        continue;
      }
      // Do not displace a required unit just to force a teaching formation.
      const remaining=except(ordered,selected);
      if (ready.length>=size && wantFront!==undefined) {
        const active=except(ready,selected)[0];
        selected.push({...active,cell:null,itemIds:[]});
        continue;
      }
      const future=remaining.find(u=>wantFront===undefined || isFront(u.characterId)===wantFront);
      const role=future?.characterId ?? (wantFront?'DA_Olaf19':'DA_Gnar19');
      const available=before.filter(u=>temporary(u) && !ids.includes(u.characterId));
      const old=available.find(u=>isFront(u.characterId)===isFront(role)) ??
        (guide && wantFront===undefined ? available[0] : undefined);
      const pick=old?.characterId ?? substitute(role,ids,[...ids,...goals]) ??
        substitute(role,ids,ids);
      if (!pick) continue;
      selected.push({instanceId:`temp:${pick}`,characterId:pick,cell:null,itemIds:[],starLevel:1});
    }
    // Stable cells make entry/exit visible and avoid artificial repositioning.
    boards.push(examplePlacement(selected.map(u=>({...u,cell:before.find(b=>same(b,u))?.cell ?? null}))));
  }
  // Only move example gear from a temporary holder leaving that very turn.
  // No free unequip, no guessing which copy wore an aggregated item.
  const returnsLater=(u:DeckUnit,index:number)=>boards.slice(index+1).some(b=>b.some(v=>same(u,v)));
  const transfers:Map<number,{from:DeckUnit; to:DeckUnit; item:string}[]> = new Map();
  for (const g of gear) {
    if (!recipes.has(g.item)) continue;
    const start=boards.findIndex(board=>board.some(u=>u.instanceId===g.instanceId));
    if (start<0) continue;
    for (const board of boards.slice(Math.max(1,start))) {
      board.find(u=>u.instanceId===g.instanceId)?.itemIds.push(g.item);
    }
    if (start<2) continue;
    const to=boards[start].find(u=>u.instanceId===g.instanceId)!;
    const from=except(boards[start-1],boards[start]).find(u=>temporary(u) &&
      !returnsLater(u,start) && !u.itemIds.length && isFront(u.characterId)===isFront(g.champion));
    if (!from) continue;
    for (let i=start-1;i>=1;i--) {
      const holder=boards[i].find(u=>same(from,u));
      if (!holder || holder.itemIds.length) break;
      holder.itemIds.push(g.item);
    }
    transfers.set(start,[...(transfers.get(start) ?? []),{from,to,item:g.item}]);
  }
  const steps=boards.map((board,index)=>{
    const previous=boards[index-1] ?? [];
    const add=index ? except(board,previous) : [];
    const leaving=except(previous,board);
    const out=leaving.filter(u=>!returnsLater(u,index));
    const bench=except(leaving,out);
    const ownedBefore=boards.slice(0,index).flat();
    const reserve=[...new Map(ownedBefore.filter(u=>
      !board.some(v=>same(u,v)) && returnsLater(u,index)).map(u=>[u.instanceId,{...u,cell:null}])).values()];
    const back=add.filter(u=>ownedBefore.some(v=>same(v,u)));
    const buy=except(add,back);
    const keep=except(board,add);
    const equip=board.flatMap(unit=>unit.itemIds.flatMap(item=>
      ownedBefore.some(u=>same(u,unit) && u.itemIds.includes(item)) ? [] : [{unit,item}]));
    const ids=board.map(u=>u.characterId);
    const groups=rosterGroups(ids);
    const last=rosterGroups(previous.map(u=>u.characterId));
    const changed=[...new Set([...groups,...last].map(g=>g.label))].flatMap(label=>{
      const count=(set:DeckUnit[])=>new Set(set.filter(u=>tags.get(u.characterId)?.includes(label)).map(u=>u.characterId)).size;
      const from=count(previous), to=count(board);
      return from!==to ? [{label,from,to}] : [];
    });
    const waiting=except(ordered,board);
    const moves=transfers.get(index) ?? [];
    const swaps=moves.map(({from,to})=>({from,to}));
    const free=except(add,moves.map(m=>m.to));
    for (const from of except(out,moves.map(m=>m.from))) {
      const place=free.findIndex(u=>isFront(u.characterId)===isFront(from.characterId));
      if (place>=0) swaps.push({from,to:free.splice(place,1)[0]});
    }
    // The board is a fixed example, never the current match. Use the trained
    // affinity only to break ties between role/trait-compatible alternatives.
    // Keep outgoing pieces first, and don't allocate one substitute twice.
    const peers=keep.map(u=>u.characterId);
    const scores=guide && buy.length ? partnerScores(peers,cheap) : undefined;
    const fallback=new Map(swaps.map(({from,to})=>[to.instanceId,from.characterId]));
    const reserved=[...ids,...fallback.values(),...reserve.map(u=>u.characterId)];
    for (const u of [...buy,...except(board,buy)]) {
      if (fallback.has(u.instanceId)) continue;
      const buying=buy.includes(u);
      const choice=substitute(u.characterId,ids,[...goals,...reserved],buying?scores:undefined) ??
        substitute(u.characterId,ids,reserved,buying?scores:undefined);
      if (choice) {
        fallback.set(u.instanceId,choice);
        reserved.push(choice);
      }
    }
    return {level:index+1,board,add,buy,out,keep,back,bench,reserve,waiting,groups,changed,fallback,swaps,equip,transfers:moves,
      cost:buy.reduce((sum,u)=>sum+price(u.characterId),0)};
  });
  return {...plan,steps,core,style,conditional};
}
export type LevelPath = NonNullable<ReturnType<typeof levelPath>>;
