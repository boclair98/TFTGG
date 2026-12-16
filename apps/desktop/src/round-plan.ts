import { name } from './guide-index';
import { price, rounds, temporary, type LevelPath } from './level-path';
import { gateFor, memberships, type Gate } from './set19-guide';
import { rateScenarios, rerollCost, xpToNext } from './shop-model';

type Step = LevelPath['steps'][number];
const has = (step:Step,id:string)=>step.board.some(u=>!temporary(u) && u.characterId===id);
const indices=new Map(rounds.map((r,i)=>[r.id,i]));
const order = (id:string)=>indices.get(id)!;
const seraphine='DA_Seraphine19_Indie';

// Final stars inform the choice of a practice target, never a purchase timestamp.
// Only chase a three-star if it is the unambiguous mode for a unique slot and
// the example can actually field it at the intended shop level.
function focus(path:LevelPath) {
  const {steps,guide}=path;
  const candidates=(guide?.lineup ?? []).filter(u=>!gateFor(u.id)?.disputed && price(u.id)<=5);
  const reroll=candidates.filter(u=>u.typical?.starLevel===3 && price(u.id)<=3 &&
    has(steps[price(u.id)+3],u.id)).sort((a,b)=>
    Number(!!b.equipment.length)-Number(!!a.equipment.length) || price(b.id)-price(a.id))[0];
  if (reroll) return {id:reroll.id,stars:3,level:price(reroll.id)+4};
  const late=candidates.filter(u=>price(u.id)>=4 && has(steps[price(u.id)+3],u.id))
    .sort((a,b)=>Number(!!b.equipment.length)-Number(!!a.equipment.length) || price(a.id)-price(b.id))[0];
  const id=late?.id ?? (has(steps[9],path.core) && price(path.core)<=5 && !gateFor(path.core)?.disputed
    ? path.core : candidates.find(u=>has(steps[9],u.id))?.id);
  if (!id) return;
  const entry=steps.find(s=>has(s,id))!.level;
  return {id,stars:2,level:Math.max(entry,price(id)+4)};
}

// Static checkpoints for a standard economy. No current game, clock, screen
// or player input is used to infer a round. Optional levels stay browsable.
export function roundPlan(path:LevelPath) {
  const goal=focus(path);
  const slow=goal?.stars===3 ? price(goal.id) : 0;
  const fast=goal && goal.level>=8;
  const times=[
    '1-2','1-3','1-4',
    slow===1?'2-3':'2-1',
    slow===1?'3-2':'2-5',
    slow===1?'4-1':'3-2',
    slow===1 || slow===2?'4-5':fast?'3-5':'4-1',
    slow?'5-2':'4-2',
    slow?'6-1':goal?.level===9?'5-2':'5-5',
    '6-5',
  ];
  const last=Math.max(goal?.level ?? 0,path.steps.filter(s=>s.add.length).at(-1)!.level);
  const firstAtFour=slow===1 && goal && has(path.steps[3],goal.id);
  const start=goal && (firstAtFour?'3-1':times[goal.level-1]);
  const followUp=firstAtFour?'3-2':slow===2?'3-5':slow===3?'4-2':goal?.level===9?'5-5':'4-5';
  // The last board can be smaller than the next level. End the chase by
  // calendar even when the level rail has no more purchases.
  const finish=slow ? times[goal!.level] : rounds[order(followUp)+1].id;
  const label=goal ? `${start} · ${firstAtFour?4:goal.level}레벨 ${name(goal.id)} ${goal.stars}성 리롤` : '레벨별 보강';
  const unlock=path.units.some(u=>u.characterId===seraphine);
  const marks=new Set([...times.slice(0,last),'2-1',...(unlock?['2-3']:[]),...(fast?['4-1']:[])]);
  if (start) {
    marks.add(start);
    marks.add(followUp);
    marks.add(finish);
  }
  const stops=rounds.filter(r=>marks.has(r.id));
  function levelAt(id:string) {
    return Math.max(1,times.slice(0,last).filter(t=>order(t)<=order(id)).length);
  }
  return {goal,slow,times,last,start,finish,followUp,label,unlock,stops,levelAt,steps:path.steps};
}
export type RoundPlan = ReturnType<typeof roundPlan>;
type Stage = typeof rounds[number];
export type RoundActions = {
  stage:Stage; previous?:Stage; next?:Stage; transition:boolean; opening:boolean;
  buy:Step['buy']; cost:number; action:string; collect?:string; condition?:string; tip?:string; stop?:string; preparation?:string;
  reserve?:number; rollTarget?:string; canLevel?:boolean; gate?:Gate; purchaseBudget?:number;
};

const shopCost=(units:Step['buy'])=>units.reduce((n,u)=>{
  const amount=price(u.characterId);
  return n+(amount<=5?amount:0);
},0);

// Plan only from the two example boards. Never count the locked unit itself
// or suggest selling a holder just to reach an unlock one round earlier.
function prepareUnlock(step:Step,upcoming:Step,goalId?:string) {
  const gates=upcoming.buy.map(u=>gateFor(u.characterId)).filter((g):g is Gate=>
    !!g && !g.disputed && (g.level ?? 1)<=step.level && !has(step,g.id));
  const gate=gates.find(g=>g.id===goalId) ?? gates.find(g=>g.deployment);
  if (!gate || gate.id===seraphine || gate.id==='DA_Pyke19') return;
  const {deployment}=gate;
  const reminder=`${name(gate.id)} 해금 준비 · ${gate.hint}`;
  if (!deployment) return reminder;
  const qualifies=(id:string)=>memberships(id).some(tag=>deployment.traits.includes(tag));
  const current=new Set(step.board.map(u=>u.characterId).filter(qualifies));
  if (current.size>=deployment.count)
    return `${name(gate.id)} 해금 · ${[...current].slice(0,deployment.count).map(name).join('·')} 함께 배치`;
  if (current.size===deployment.count-1) {
    const candidate=upcoming.buy.find(({characterId:id})=>qualifies(id) && !gateFor(id) && !current.has(id) &&
      rateScenarios(step.level,price(id))[0].current>0);
    const replace=upcoming.out.find(u=>!qualifies(u.characterId));
    if (candidate && replace) {
      const unit=name(candidate.characterId);
      return `${unit} 보이면 한 장 사기 → ${name(replace.characterId)} 대신 잠깐 배치해 ${name(gate.id)} 해금`;
    }
  }
  return reminder;
}

// A non-upgrade round must not replay the sales or gear swaps from the last
// board change. The opening is a shopping list, not a claim of ownership.
export function roundActions(plan:RoundPlan,step:Step,id:string):RoundActions {
  const {goal,slow,times,last,start,finish,followUp,unlock,stops}=plan;
  const stage=rounds.find(r=>r.id===id)!;
  const level=step.level;
  const optional=level>last;
  const opening=id==='2-1';
  const entry=times[level-1]===id && !optional;
  const transition=stage.allowBudget && !optional && (opening || entry);
  const previous=stops.filter(s=>order(s.id)<order(id)).at(-1);
  const next=optional ? undefined : stops.find(s=>order(s.id)>order(id));
  const buy=transition ? opening ? [...step.board,...step.reserve] : step.buy : [];
  const cost=shopCost(buy);
  const base={stage,previous,next,transition,opening,buy,cost};
  const paused=stage.kind==='공동 선택' ? '공동 선택에서 재료 고르기' :
    stage.kind==='조우' ? '조우 효과 확인하기' : !stage.allowBudget ? '첫 보상 확인하기' : '';
  if (paused || optional) return {...base,action:paused || `${last}레벨 명단 유지 · 추가 XP 생략`,reserve:undefined};

  const natural=slow===1 && level<=5;
  const xp=natural ? `${level}레벨 · XP 사지 않기` : entry ? `${level}레벨 올리기` : `${level}레벨 유지`;
  const early=unlock && order(id)<order('2-4');
  const rolling=goal && start && order(id)>=order(start) && order(id)<order(finish) &&
    stage.kind!=='몬스터' && has(step,goal.id);
  const delayed=!slow && id===followUp && !!start && plan.levelAt(start)===level && level>=8;
  const stabilize=slow && id===start && (slow!==1 || level===4);
  const reserve=rolling ? slow ? stabilize ? 32 : 50 : 10 : undefined;
  const stars=stabilize ? 2 : goal?.stars;
  const target=goal && name(goal.id);
  const gate=goal && gateFor(goal.id);
  let action=`${xp} · 리롤 없이 저축`;
  let condition:string|undefined;
  let tip:string|undefined;
  let collect:string|undefined;
  let preparation:string|undefined;
  if (early) {
    action=`${xp} · 2-4 전까지 세라핀 해금용 리롤 총 4회`;
    tip='이미 돌린 횟수 포함 · 4회 채우면 멈추기';
    if (opening && has(step,'DA_Ziggs19') && step.waiting.some(u=>u.characterId==='DA_Kobuko19'))
      preparation='코부코 해금 · 직스 2성 만들고 아이템 1개 주기';
  } else if (rolling) {
    action=`${delayed?`아직 ${level-1}레벨이면 ${level}레벨로`:xp} · ${gate?'해금 후 ':''}리롤하며 ${target} 사기`;
    if (slow) tip=stabilize ? '2성 완성 후에는 50골드 초과분만 쓰기' :
      `${finish}부터 3성 추격 중단 · ${goal.level<last?'레벨업 준비':'기존 보드 유지'}`;
    else if (id===start) condition=`XP와 구매비를 빼고 ${reserve}골드가 안 남으면 ${followUp}까지 미루기`;
    else tip=delayed ? '뒤늦게 레벨을 올렸다면 이전 단계의 교체 순서 따르기' : '이미 2성이면 리롤 없이 저축';
  } else if (goal && id===finish) {
    action=`${xp} · ${target} ${slow?'3성 추격':'리롤'} 종료`;
    tip=`미완성이어도 리롤 중단 · ${level<last?`${times[level]} 레벨업 비용 모으기`:'현재 보드로 저축'}`;
  } else if (opening && !natural) {
    condition='네 번째 기물이 없으면 XP 구매도 보류';
  } else if (entry && level>=7) {
    tip='새 기물을 확보할 때까지 기존 기물 유지';
  }
  if (!early && !rolling && next && plan.levelAt(next.id)===level+1 && stops.some(s=>s.id===id))
    preparation=prepareUnlock(step,plan.steps[level],goal?.id);
  if (!transition && !rolling && !early && !preparation && id!==finish) {
    // Only pre-buy an upcoming permanent unit that can already appear in
    // this shop. A natural hit is optional and never counts as a later sale.
    const available=plan.steps[level]?.buy.find(u=>!temporary(u) && !gateFor(u.characterId) &&
      rateScenarios(level,price(u.characterId))[0].current>0);
    const pick=step.board.find(u=>u.characterId===goal?.id && !temporary(u) && !gateFor(u.characterId) &&
      level<(goal?.level ?? 0)) ?? step.board.find(u=>!temporary(u) && !gateFor(u.characterId) && price(u.characterId)<=3);
    if (available) collect=`${name(available.characterId)} 보이면 한 장 사서 대기 · ${times[level]} 투입`;
    else if (pick) collect=`${name(pick.characterId)} 자연 상점에서 2성까지만 사기`;
  }
  const stop=rolling ? `${target} ${stars}성 완성 또는 ${reserve}골드 남기고 중단` : undefined;
  // If levelling was deferred, reserve the original upgrade's shopping list
  // without repeating the sale instructions for players already at this level.
  const budgetUnits=delayed ? step.buy : buy;
  const purchaseBudget=rolling ? shopCost(budgetUnits)+
    (budgetUnits.some(u=>u.characterId===goal.id)?0:price(goal.id)) : undefined;
  return {...base,action,collect,preparation,condition,tip,stop,reserve,rollTarget:rolling?goal?.id:undefined,
    canLevel:(entry || delayed) && !natural,gate:rolling?gate:undefined,purchaseBudget};
}

export function roundBudget(level:number,gold:number,remaining:number,purchase:number,keep:number) {
  if (![gold,remaining,purchase,keep].every(n=>Number.isInteger(n) && n>=0 && n<=999) ||
      !Number.isInteger(level) || level<3 || level>10 || remaining>xpToNext[level-1]) return;
  const xp=4*Math.ceil(remaining/4);
  const balance=gold-xp-purchase-keep;
  return {xp,short:Math.max(0,-balance),rolls:Math.max(0,Math.floor(balance/rerollCost))};
}
