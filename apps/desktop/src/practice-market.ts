import type { Situation } from './coach';
import { name, partIds, recipes } from './guide-index';
import { rounds, price } from './level-path';
import { conflictsWith, gateFor } from './set19-guide';
import { nominalCopies, rateScenarios, shopSize, shopUnits, starCopies } from './shop-model';
import { newUnit } from './model';

// Manual setup and paid purchases can coexist. Never turn a free edit into
// sale proceeds, including through a merge with a purchased copy.
export type PracticeUnit = import('./types').DeckUnit & { edited?:boolean };

// Hand-authored shop slots are part of a hypothetical exercise, never a game feed.
export function canTrade(state:Pick<Situation,'round'|'effect'|'level'>) {
  return state.level>=2 && state.level<=10 && state.effect==='normal' && !!rounds.find(r=>r.id===state.round)?.allowBudget;
}

export function heldCopies(units:PracticeUnit[],id:string) {
  return units.filter(u=>u.characterId===id).reduce((n,u)=>n+starCopies[u.starLevel-1],0);
}

export function offerAllowed(state:Situation,id:string,others:string[]) {
  const unit=shopUnits.get(id);
  if (!unit || !canTrade(state) || (unit.gate?.disputed && !state.assumeDisputed) || (unit.gate?.level ?? 0)>state.level) return false;
  if (!rateScenarios(state.level,unit.cost).some(r=>r.current>0)) return false;
  const copies=heldCopies(state.units,id);
  return copies<9 && copies+others.filter(other=>other===id).length<nominalCopies[unit.cost] &&
    !conflictsWith(id,[...state.units.map(u=>u.characterId),...others]);
}

export function availableShop(state:Situation) {
  const slots:string[]=[];
  for (let i=0;i<shopSize;i++) {
    const id=state.shop?.[i] ?? '';
    slots.push(id && offerAllowed(state,id,slots)?id:'');
  }
  return slots;
}

// The journal records exactly what was seen. Only the exercise combines
// components when a second one is deliberately given to the same holder.
export function equipPiece(unit:PracticeUnit,id:string,recording:boolean) {
  const worn=unit.itemIds;
  const part=!recording && partIds.includes(id) ? worn.findIndex(i=>partIds.includes(i)) : -1;
  let next:string[];
  if (part>=0) {
    const craft=[...recipes].find(([, [a,b]])=>(a===id && b===worn[part]) || (b===id && a===worn[part]));
    if (!craft) return;
    next=worn.map((item,i)=>i===part?craft[0]:item);
  } else next=[...worn,id];
  if (next.length>3 || (next.length>1 && next.some(i=>i.includes('ThiefsGloves')))) return;
  return {...unit,itemIds:next};
}

// The practice convention keeps a fielded copy first. Preserve all items,
// returning overflow (including incompatible gloves) to the inventory.
export function mergeCopies(input:PracticeUnit[], inventory:string[], id:string, firstStar=1) {
  let units=input, kept:PracticeUnit|undefined;
  const loose=[...inventory];
  for (let star=firstStar;star<3;star++) {
    const group=units.filter(u=>u.characterId===id && u.starLevel===star)
      .sort((a,b)=>Number(a.cell===null)-Number(b.cell===null)).slice(0,3);
    if (group.length<3) break;
    let merged:PracticeUnit={...group[0],starLevel:star+1,itemIds:[],edited:group.some(u=>u.edited)};
    for (const item of group.flatMap(u=>u.itemIds)) {
      const worn=equipPiece(merged,item,false);
      if (worn) merged=worn;
      else loose.push(item);
    }
    kept=merged;
    units=units.filter(u=>!group.slice(1).includes(u)).map(u=>u===group[0]?kept!:u);
  }
  return {units,loose,kept};
}

type Trade = {patch:Partial<Situation>; message:string; selected?:string} | {error:string};
function simulatePurchase(state:Situation,piece:PracticeUnit) {
  const id=piece.characterId;
  const merged=mergeCopies([...state.units,piece],state.loose,id);
  const cost=price(id);
  const error=cost>state.gold?`${cost-state.gold}골드 부족`:
    merged.units.filter(u=>u.cell===null).length>9?'대기석을 한 칸 비우세요.':'';
  return {...merged,cost,error};
}
export function previewPurchase(state:Situation,id:string) {
  const {cost,error,kept}=simulatePurchase(state,{instanceId:'preview',characterId:id,cell:null,starLevel:1,itemIds:[]});
  return {cost,star:kept?.starLevel ?? 1,error};
}
export function buyOffer(state:Situation,slot:number,create=newUnit):Trade {
  const shop=availableShop(state);
  const id=shop[slot];
  if (!id) return {error:'구매할 수 없는 칸이에요.'};
  const piece=create(id,null);
  const {cost,error,units,loose,kept}=simulatePurchase(state,piece);
  if (error) return {error};
  shop[slot]='';
  const next={...state,units,loose,gold:state.gold-cost,shop};
  return {patch:{units,loose,gold:next.gold,shop:availableShop(next)},selected:(kept ?? piece).instanceId,
    message:`${name(id)} ${kept?`${kept.starLevel}성 합성`:'구매'} · −${cost}골드`};
}

export function saleValue(unit:PracticeUnit,assumeDisputed=false) {
  if (unit.edited || !shopUnits.has(unit.characterId) || (gateFor(unit.characterId)?.disputed && !assumeDisputed)) return;
  const cost=price(unit.characterId);
  return cost*starCopies[unit.starLevel-1]-(unit.starLevel>1 && cost>1 ? 1 : 0);
}

export function sellPiece(state:Situation,instance:string):Trade {
  const unit=state.units.find(u=>u.instanceId===instance);
  const value=unit && saleValue(unit,state.assumeDisputed);
  if (!unit || !canTrade(state) || value===undefined) {
    return {error:'일반 상점의 확인된 기물만 판매할 수 있어요.'};
  }
  if (state.gold+value>999) return {error:'판매 후 999골드를 초과해요.'};
  return {patch:{units:state.units.filter(u=>u!==unit),loose:[...state.loose,...unit.itemIds],gold:state.gold+value},
    message:`${name(unit.characterId)} 판매 · +${value}골드`};
}
