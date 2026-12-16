import { champions, guides, items, name, recipes, type GuideFocus } from './guide-index';
import { isFront } from './example-placement';
import { price, type LevelPath } from './level-path';
import { conflictsWith, fieldSlots, gateFor, rosterGroups, shopRestriction, teamSlots } from './set19-guide';
import { availableShop, buyOffer, canTrade, heldCopies, previewPurchase, saleValue, sellPiece, type PracticeUnit } from './practice-market';
import { matchPlan } from './match-plan';
import { completionFit, partnerScores } from './roster-recommendations';
import { rateScenarios, rerollCost } from './shop-model';
import type { DeckUnit } from './types';

export type Lesson={id:string;level:number;preferred?:GuideFocus;conditional?:boolean;round?:string};
export type Situation = {
  level:number; round:string; hp:number; gold:number; streak:number; damage:number;
  units:PracticeUnit[]; loose:string[]; shop?:string[]; effect:'normal'|'economy'|'special'; assumeDisputed?:boolean;
};
export const scenarios = [
  {label:'연승',hp:90,gold:50,streak:4,level:5,round:'3-1',damage:0},
  {label:'연패',hp:55,gold:35,streak:-3,level:6,round:'3-5',damage:9},
  {label:'딜러 없음',hp:25,gold:45,streak:-2,level:8,round:'5-1',damage:12},
  {label:'장비 불일치',hp:68,gold:32,streak:0,level:6,round:'3-2',damage:0},
  {label:'핵심 미등장',hp:43,gold:38,streak:-2,level:7,round:'4-2',damage:8},
];
export const validTargets=guides.filter(g=>g.supported && g.steps.length>=6);
const signature=(ids:string[])=>[...ids].sort().join('|');
const targets=validTargets.map(g=>({
  guide:g, ids:g.steps.map(u=>u.characterId),key:signature(g.deck.unitIds),
  equipment:new Set(g.gear.filter(e=>recipes.has(e.item)).map(e=>e.item)),
}));
export function exampleState(path:LevelPath,index:number,initialLevel?:number):Situation {
  const {hp,gold,streak,round,damage,level:base}=scenarios[index];
  const level=initialLevel ?? base;
  const step=path.steps[level-1];
  const units=[...step.board,...step.reserve].filter(u=>{
    if (index===2) return isFront(u.characterId) && u.characterId!==path.core;
    return index!==4 || u.characterId!==path.core;
  }).map(u=>({...u,itemIds:index===3?[]:[...u.itemIds]}));
  const foreign=[...recipes.keys()].find(id=>!path.gear.some(g=>g.item===id) && !path.guide?.gear.some(g=>g.item===id));
  // A board chosen by level doesn't tell us which stage the player reached.
  return {level,round:initialLevel ? '' : round,hp,gold,streak:initialLevel ? 0 : streak,damage,units,loose:index===3 && foreign ? [foreign] : [],effect:'normal',assumeDisputed:path.conditional};
}

// Each physical piece matches one slot regardless of its star level. For each
// duplicate, retain the most upgraded copy before counting transition costs.
export function compareRoster(ids:string[],units:DeckUnit[]) {
  const unused=[...units].sort((a,b)=>b.starLevel-a.starLevel || Number(a.cell===null)-Number(b.cell===null));
  const retained:DeckUnit[]=[], missing:string[]=[];
  for (const id of ids) {
    const pos=unused.findIndex(u=>u.characterId===id);
    if (pos<0) missing.push(id);
    else retained.push(...unused.splice(pos,1));
  }
  return {missing,retained,unused,cost:missing.reduce((sum,id)=>sum+price(id),0)};
}

type Transition = {
  retained:DeckUnit[]; exits:DeckUnit[]; offered:string[]; remaining:string[]; gap:number;
};

// Rehearse purchases in order on a private copy. A purchase occupies the bench
// until it merges or goes onto the field. Never fund it with a later refund.
export function transitionPlan(input:Situation,c:Transition) {
  let state=input;
  const rows:string[]=[];
  const exits=[...c.exits];
  const pending=[...c.offered,...c.remaining];
  const names=(ids:string[])=>ids.map(name).join(' · ');
  let needsSpace=false,spent=0;
  const value=(u:PracticeUnit)=>saleValue(u,state.assumeDisputed);
  function release(unit:PracticeUnit) {
    const sale=sellPiece(state,unit.instanceId);
    if ('patch' in sale) {
      rows.push(`${name(unit.characterId)} 팔기 · +${value(unit)}골드`);
      state={...state,...sale.patch};
    } else {
      rows.push(`${name(unit.characterId)} 빼기 · 환급 없이 편집`);
      state={...state,units:state.units.filter(u=>u.instanceId!==unit.instanceId)};
    }
    exits.splice(exits.indexOf(unit),1);
  }
  function deploy(instance:string) {
    const unit=state.units.find(u=>u.instanceId===instance);
    if (!unit || unit.cell!==null) return;
    while (fieldSlots(state.units)+teamSlots(unit.characterId)>state.level && exits.length) release(exits[0]);
    if (fieldSlots(state.units)+teamSlots(unit.characterId)>state.level) return;
    const front=isFront(unit.characterId);
    const cell=Array.from({length:14},(_,i)=>i+(front?0:14)).find(n=>!state.units.some(u=>u.cell===n))!;
    rows.push(`${name(unit.characterId)} → ${front?'앞줄':'뒷줄'} 배치`);
    state={...state,units:state.units.map(u=>u===unit?{...u,cell}:u)};
  }
  if (!canTrade(input)) {
    rows.push('일반 상점이 열리는 구간 선택하기');
  } else {
    for (const unit of c.retained) if (unit.cell===null) deploy(unit.instanceId);
    while (pending.length) {
      const id=pending[0];
      const slot=availableShop(state).indexOf(id);
      if (slot<0) {
        if (price(id)>5) {
          rows.push(`${name(id)} 해금 후 직접 추가 · 거래 제외`);
          break;
        }
        const gate=shopRestriction(id,state.level,state.units.map(u=>u.characterId),state.assumeDisputed);
        if (gate || !availableShop({...state,shop:[id]})[0]) {
          rows.push(`${name(id)} · ${gate ?? '등장 조건 확인하기'}`);
          break;
        }
        rows.push(`다음 상점에서 ${name(id)} 찾기`);
        state={...state,shop:[id]};
      }
      const cost=price(id);
      if (previewPurchase({...state,gold:Math.max(cost,state.gold)},id).error) {
        needsSpace=true;
        rows.push('대기석 한 칸 비우고 다시 비교하기');
        break;
      }
      if (state.gold<cost) {
        const sellable=exits.filter(u=>value(u)!==undefined);
        const short=cost-state.gold-sellable.reduce((sum,u)=>sum+value(u)!,0);
        if (short>0) {
          rows.push(`판매금 외에 ${short}골드 더 모으기`);
          break;
        }
        for (const unit of sellable) {
          release(unit);
          if (state.gold>=cost) break;
        }
      }
      const result=buyOffer(state,slot<0?0:slot,(characterId,cell)=>({
        characterId,cell,instanceId:`plan:${pending.length}:${id}`,starLevel:1,itemIds:[],
      }));
      if ('error' in result) {rows.push(result.error);break;}
      state={...state,...result.patch};
      spent+=cost;
      const bought=state.units.find(u=>u.instanceId===result.selected)!;
      rows.push(`${name(id)} 사기 · −${cost}골드${bought.starLevel>1?' · 합성':''}`);
      deploy(bought.instanceId);
      pending.shift();
    }
    if (!pending.length) for (const unit of [...exits]) release(unit);
  }
  if (pending.length) rows.push(`남은 기물 · ${names(pending)}`);
  if (c.gap) rows.push(`전장 ${c.gap}칸 더 열기${input.level+c.gap>10?' · 추가 칸 필요':''}`);
  if (!pending.length && !c.gap) rows.push('목표 배치와 비교하기');
  // Selling to make room can fund a later purchase just like selling for cash.
  return {rows,needsSpace,requiresSale:!pending.length && spent>input.gold};
}

// Only rerank feasible overlaps; a learned association alone cannot create
// a transition that has no matching piece, offer or item.
export function similarBoards(state:Situation,exclude?:string) {
  const gear=[...new Set([...state.loose,...state.units.flatMap(u=>u.itemIds)].filter(id=>recipes.has(id)))];
  const shop=availableShop(state).filter(Boolean);
  if (!gear.length && !state.units.length && !shop.length) return [];
  const owned=state.units.map(u=>u.characterId);
  const scores=partnerScores(owned);
  const seen=[...owned,...shop];
  const urgent=survivalRisk(state);
  const current=exclude && matchPlan(exclude);
  const excluded=current && signature(current.units.map(u=>u.characterId));
  const capped=new Set(owned.filter(id=>heldCopies(state.units,id)>=9));
  return targets.filter(t=>t.key!==excluded && !t.ids.some(id=>conflictsWith(id,seen)) &&
    ![...capped].some(id=>t.ids.filter(unit=>unit===id).length>owned.filter(unit=>unit===id).length)).map(t=>{
    const {missing,retained,unused,cost}=compareRoster(t.ids,state.units);
    const matched=gear.filter(id=>t.equipment.has(id));
    const overlap=retained.length / (t.ids.length+unused.length);
    const upgraded=retained.filter(u=>u.starLevel>1).length;
    const remaining=[...missing];
    const offered=shop.filter(id=>{
      const i=remaining.indexOf(id);
      if (i<0) return false;
      remaining.splice(i,1);
      return true;
    });
    const shopCost=offered.reduce((n,id)=>n+price(id),0);
    const blocked=missing.flatMap(id=>{
      const why=shopRestriction(id,state.level,seen,state.assumeDisputed);
      if (why) return [`${name(id)} · ${why}`];
      if (price(id)>5) return [`${name(id)} · 특수 비용`];
      return canTrade(state) && !rateScenarios(state.level,price(id)).some(r=>r.current>0)
        ? [`${name(id)} · 현재 레벨 등장률 0%`] : [];
    });
    const gap=Math.max(0,fieldSlots(t.guide.steps)-state.level);
    const economy=missing.some(id=>price(id)>5)?undefined:budget(state,cost,0,0);
    const exits=unused.filter(u=>u.cell!==null);
    const canSell=exits.length>0 && exits.every(u=>saleValue(u,state.assumeDisputed)!==undefined);
    const refund=canSell?exits.reduce((sum,u)=>sum+saleValue(u,state.assumeDisputed)!,0):0;
    const afterSale=economy && canSell && state.gold+refund<=999 ? {exits,refund,balance:economy.balance+refund,
      interest:economy.balance+refund<0?null:interest(economy.balance+refund)}:undefined;
    const short=economy ? Math.max(0,-economy.balance) : 0;
    const supply=offered.filter(id=>!previewPurchase(state,id).error).length*(urgent?1.3:.65)*Math.min(1,state.gold/Math.max(1,shopCost));
    const similarity=overlap*6 + (gear.length ? matched.length/gear.length*2 : 0) + upgraded/t.ids.length + supply;
    const difficulty=blocked.length*.25+gap*.12+short/Math.max(1,cost);
    const learned=retained.length?completionFit(scores,missing):0;
    const fit=similarity*(1+.25*learned)/(1+difficulty*(urgent?2:1));
    return {guide:t.guide,missing,retained,cost,matched,fit,learned,blocked,offered,shopCost,economy,afterSale,short,exits,remaining,gap};
  }).filter(c=>c.fit>0).sort((a,b)=>b.fit-a.fit || a.cost-b.cost || b.guide.deck.sampleBoards-a.guide.deck.sampleBoards)
    .slice(0,3).map(c=>{
      const plan=transitionPlan(state,c);
      const risks=[c.blocked.length && '등장 조건 확인',plan.requiresSale?'교체 기물 판매 필요':c.short && `${c.short}골드 부족`,
        c.gap && `전장 ${c.gap}칸 부족`].filter(Boolean);
      const risk=plan.needsSpace?'대기석 부족':risks.join(' · ') || (c.remaining.length ? urgent?'미등장 기물 필요':'추가 탐색 필요':'명단 확보 가능');
      return {...c,rows:plan.rows,risk};
    });
}
const interest=(gold:number)=>Math.min(5,Math.floor(gold/10));
export function budget(state:Pick<Situation,'level'|'round'|'effect'|'gold'>, purchase:number, rolls:number, xp:number) {
  if (!canTrade(state)) return;
  if (![state.gold,purchase,rolls,xp].every(n=>Number.isSafeInteger(n) && n>=0 && n<=999)) return;
  const spent=purchase+rolls*rerollCost+xp;
  const balance=state.gold-spent;
  return {spent,balance,interest:balance<0?null:interest(balance),loss:balance<0?null:interest(state.gold)-interest(balance)};
}
const survivalRisk=(state:Situation)=>state.hp<=30 || (state.damage>0 && state.hp<=state.damage*2);

// A bounded rehearsal drill, not a claim about optimal play. Buy money and
// minimum savings are never counted twice as reroll money.
export function spendingPlan(state:Situation, purchase:number, limit:number) {
  if (!budget(state,purchase,limit,0)) return;
  const risk=survivalRisk(state);
  const floor=state.damage>=state.hp?0:risk?10:state.streak<=-2?20:state.streak>=2?50:30;
  const reserve=Math.min(state.gold,floor);
  const rolls=Math.min(limit,Math.max(0,Math.floor((state.gold-reserve-purchase)/rerollCost)));
  return {reserve,rolls,spend:rolls*rerollCost,canBuy:state.gold>=reserve+purchase};
}
export function assess(path:LevelPath,state:Situation) {
  const field=state.units.filter(u=>u.cell!==null);
  const used=fieldSlots(field);
  const bench=state.units.length-field.length;
  const forward=field.filter(u=>isFront(u.characterId));
  const misplaced=field.filter(u=>(u.cell!<14)!==isFront(u.characterId));
  const owned=state.units.filter(u=>u.characterId===path.core);
  const target=path.units.map(u=>u.characterId);
  const diff=compareRoster(target,state.units);
  const gear=[...state.loose,...state.units.flatMap(u=>u.itemIds)];
  const foreign=gear.filter(id=>recipes.has(id) && !path.gear.some(g=>g.item===id) && !path.guide?.gear.some(g=>g.item===id));
  const componentPairs=[...recipes].filter(([_,[a,b]])=>state.loose.includes(a) &&
    (a===b?state.loose.filter(id=>id===a).length>=2:state.loose.includes(b))).map(([id])=>id);
  const risk=survivalRisk(state);
  const losing=state.streak<=-2;
  const key=name(path.core);
  const reasons:string[]=[];
  const shop=availableShop(state).filter(Boolean);
  const held=[...state.units.map(u=>u.characterId),...shop];
  const locked=owned.length?undefined:shopRestriction(path.core,state.level,held,state.assumeDisputed);
  const incompatible=target.some(id=>conflictsWith(id,held));
  if (incompatible) reasons.push('다른 아칼리를 보유해 이 명단은 완성할 수 없어요. 전환 후보와 비교해요.');
  if (locked) reasons.push(`${key} · ${locked}. 해금 전에는 같은 역할을 맡길 기물로 연습해요.`);
  else if (!owned.length) reasons.push(`${key} 미보유. ${isFront(path.core)?'앞줄':'뒷줄'} 대체 기물을 유지한 경우와 교체한 경우를 비교해요.`);
  else if (owned.every(u=>u.cell===null)) reasons.push(`${key} 대기 중. 전장 특성에는 포함되지 않아요.`);
  else if (owned.every(u=>u.starLevel===1) && owned.length>=2) reasons.push(`${key} 1성 ${owned.length}장. 2성까지 ${Math.max(0,3-owned.length)}장 더 필요해요.`);
  if (used<state.level) reasons.push(`전장 ${state.level-used}자리 여유. ${bench?'대기석 기물을 쓴 배치와 비교해요.':'레벨을 더 올려도 빈자리가 바로 강해지지는 않아요.'}`);
  if (!forward.length) reasons.push('앞줄 역할이 없어요. 뒷줄이 첫 공격을 받는지 확인해요.');
  else if (field.length===forward.length) reasons.push('뒷줄 공격 역할이 없어요. 앞줄이 버틴 시간과 피해량을 함께 비교해요.');
  if (misplaced.length) reasons.push(`배치 실험 · ${misplaced.map(u=>name(u.characterId)).join(', ')}의 위치가 역할 예시와 달라요. 먼저 쓰러지는 순서를 비교해요.`);
  if (foreign.length) reasons.push(`장비 불일치 · ${foreign.map(i=>items.get(i)!.name).join(', ')}. 관측 예시에 없다는 뜻이며 사용할 수 없는 장비는 아니에요.`);
  if (state.effect!=='normal') reasons.push('증강·특수 규칙으로 비용이나 확률이 바뀔 수 있어 일반 계산을 멈췄어요.');
  if (state.damage>0) reasons.push(`직전 패배와 똑같이 ${state.damage}씩 잃는 가정에서 ${Math.ceil(state.hp/state.damage)}번이면 체력이 소진돼요. 다음 전투 예측은 아니에요.`);
  const headline=risk?'생존과 전환 · 전장 보강':losing?'연패를 끊을 앞줄 보강하기':
    state.streak>=2?'연승 중 · 이자 지키기':'기물과 배치 점검하기';
  const affordable=shop.filter(id=>price(id)<=state.gold);
  const scores=partnerScores(state.units.map(u=>u.characterId),affordable);
  const offers=affordable.filter(id=>diff.missing.includes(id) && !previewPurchase(state,id).error)
    .sort((a,b)=>(scores.get(b) ?? -Infinity)-(scores.get(a) ?? -Infinity));
  const offer=offers[0];
  if (offers.length>1 && scores.has(offer)) reasons.push(`AI 조합 추천 · 구매 가능한 목표 기물 중 ${name(offer)}를 먼저 비교해요.`);
  const ready=state.units.filter(u=>u.cell===null);
  const clearBench='대기석 한 칸 비우기';
  const role=(front:boolean)=>{
    const waiting=ready.find(u=>isFront(u.characterId)===front && teamSlots(u.characterId)<=state.level-used+1);
    const available=affordable.find(id=>isFront(id)===front && !previewPurchase(state,id).error);
    const line=front?'앞줄':'뒷줄';
    const place=(slots:number)=>used+slots>state.level?`전장 기물 1명과 교체 후 ${line}에 놓기`:`${line}에 놓기`;
    if (waiting) return `대기석 ${name(waiting.characterId)} → ${place(teamSlots(waiting.characterId))}`;
    if (available) return `${name(available)} ${price(available)}골드에 사서 ${place(teamSlots(available))}`;
    if (affordable.some(id=>isFront(id)===front)) return clearBench;
    const example=path.steps[state.level-1].board.find(u=>isFront(u.characterId)===front && !gateFor(u.characterId));
    return `${example?name(example.characterId):front?'방어 기물':'공격 기물'} 확보 후 ${place(1)}`;
  };
  const substitute=path.steps[state.level-1].board.find(u=>u.characterId!==path.core && isFront(u.characterId)===isFront(path.core));
  const goal=incompatible?'다른 아칼리가 없는 덱으로 전환하기':
    !field.length && !bench && !offer?'연습 전장에 기물 추가하기':
    !forward.length && field.length && state.level>1?role(true):
    field.length===forward.length && field.length && state.level>1?role(false):
    misplaced.length?`${name(misplaced[0].characterId)} ${isFront(misplaced[0].characterId)?'앞줄':'뒷줄'}로 옮겨 보기`:
    foreign.length?'보유 장비가 맞는 전환 후보 보기':
    offer?`${name(offer)} ${price(offer)}골드에 사기`:
    affordable.some(id=>diff.missing.includes(id))?clearBench:
    locked?`${key} 해금 전에는 대체 기물 유지하기`:
    !owned.length?`${key} 미보유 · ${substitute?name(substitute.characterId):'같은 역할의 기물'}로 대체하기`:
    owned.every(u=>u.cell===null)?`대기석 ${key} → ${isFront(path.core)?'앞줄':'뒷줄'}`:
    used<state.level?'레벨업 전에 빈자리 채우기':
    state.level<10?'추가할 기물을 확보한 뒤 레벨업 비용 비교하기':'같은 역할의 2성으로 교체해 보기';
  return {field,used,bench,forward,owned,diff,componentPairs,headline,reasons,goal,risk,locked,groups:rosterGroups(field.map(u=>u.characterId))};
}

export function importable(units:DeckUnit[]) {
  return !!units.length && fieldSlots(units)<=10 && units.filter(u=>u.cell===null).length<=9 &&
    units.every(u=>champions.has(u.characterId) && u.starLevel<=3 && u.itemIds.length<=3 && u.itemIds.every(i=>items.has(i)));
}
