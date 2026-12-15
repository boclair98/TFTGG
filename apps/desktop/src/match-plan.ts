import starter from '../electron/starter-guide.json';
import library from './guide-library.json';
import { guides, guideTitle, recipes, type GuideFocus, type GuideInfo } from './guide-index';
import type { DeckUnit } from './types';
import { guideBoard } from './example-placement';

export const matchKey = 'tftgg.match.' + library.catalog.releaseId;
export type Match = {
  id:string;
  stage:number;
  bought:string[];
  crafted:string[];
  flipped?:boolean;
  preferred?:GuideFocus;
  layouts?:Record<number,{cells:number[];active:boolean}>;
};

export const starterRoles: Record<string, string> = {
  DA_Gnar19: '올라프가 공격을 받아 주는 동안 뒤에서 공격해요.',
  DA_Olaf19: '적과 먼저 맞붙어 뒤에 있는 나르를 지켜요.',
  DA_Gragas19: '브라움 옆에서 적의 공격을 나눠 받아요.',
  DA_Braum19: '가고일 돌갑옷을 주면 여러 적에게 공격받을 때 더 잘 버텨요.',
  DA_Kaisa19: '구인수의 격노검을 주면 싸울수록 공격 속도가 빨라져요.',
  DA_Draven19: '나르와 카이사 사이에서 함께 공격해요.',
  DA_Yorick19: '카이사와 같은 쪽 앞줄에서 다가오는 적을 막아요.',
};

export const starterStages = [
  { level: 2, label: '초반', ids: ['DA_Gnar19', 'DA_Olaf19'], tip: '앞줄에 올라프, 뒷줄에 나르를 놓아요. 같은 1성 챔피언 3명을 모으면 2성이 돼요.' },
  { level: 5, label: '중반', ids: ['DA_Gragas19', 'DA_Braum19', 'DA_Kaisa19'], tip: '브라움은 앞에, 카이사는 뒤에 둬요. 없으면 같은 역할의 2성을 써 보세요.' },
  { level: 7, label: '완성', ids: ['DA_Draven19', 'DA_Yorick19'], tip: '요릭은 앞줄, 드레이븐은 뒷줄에 추가해요. 카이사가 먼저 쓰러지면 반대편 뒤로 옮겨 보세요.' },
];
const opening = starterStages.flatMap(s=>s.ids.map(id=>starter.deck.units.find(u=>u.characterId===id)!));
const targets = new Map(guides.filter(g=>g.steps.length>=6).map(g=>[g.deck.id,g]));

export function matchPlan(id:string, preferred?:GuideFocus) {
  const guide = targets.get(id);
  if (!guide && id!=='starter') return;
  const units:DeckUnit[] = guide?.steps ?? opening;
  const sizes = guide ? [4,Math.min(6,units.length-1),units.length] : starterStages.map(s=>s.level);
  const examples = guide ? sampleGear(guide,preferred) : opening.flatMap(u=>
    u.itemIds.map(item=>({champion:u.characterId,item,instanceId:u.instanceId})));
  const gear = examples.map(entry=>({...entry,key:`${entry.instanceId}:${entry.item}`}));
  return {guide,units,sizes,gear,title:guide ? guideTitle(guide) : '나르와 올라프'};
}

// Each stage has a separate B layout. Store cells in lineup order, before mirroring.
export function matchBoard(match:Match,units:DeckUnit[],size:number) {
  const layout=match.layouts?.[match.stage];
  const base=layout?.active ? units.slice(0,size).map((unit,i)=>({...unit,cell:layout.cells[i]})) : units;
  return guideBoard(base,size,!!match.flipped);
}

export function changeLayout(match:Match,units:DeckUnit[],size:number,action:'basic'|'custom'|'reset'|{id:string;cell:number}):Match {
  const current=match.layouts?.[match.stage];
  const defaults=units.slice(0,size).map(u=>u.cell!);
  const cells=action==='reset' || !current ? defaults : [...current.cells];
  if (typeof action==='object') {
    const index=units.findIndex(u=>u.instanceId===action.id);
    if (index<0 || index>=size || !validCell(action.cell)) return match;
    const destination=match.flipped ? action.cell+6-2*(action.cell%7) : action.cell;
    const occupant=cells.indexOf(destination);
    if (occupant!==-1) cells[occupant]=cells[index];
    cells[index]=destination;
  }
  return {...match,layouts:{...match.layouts,[match.stage]:{cells,active:action!=='basic'}}};
}

function validCell(cell:unknown):cell is number {
  return typeof cell==='number' && Number.isInteger(cell) && cell>=0 && cell<28;
}

function readLayouts(value:unknown,sizes:number[]) {
  if (!value || typeof value!=='object') return;
  const layouts:NonNullable<Match['layouts']>={};
  sizes.forEach((size,stage)=>{
    const entry=(value as Record<number,{cells?:unknown;active?:unknown}>)[stage];
    const cells=entry?.cells;
    if (Array.isArray(cells) && cells.length===size && cells.every(validCell) && new Set(cells).size===size) {
      layouts[stage]={cells,active:entry.active===true};
    }
  });
  return layouts;
}

// Show one craftable example per wearer, retaining the player's choice first.
function sampleGear(guide:GuideInfo, preferred?:GuideFocus) {
  const examples = guide.lineup.flatMap(slot=>{
    // Aggregated gear has no copy identifier. Never assign it to multiple copies.
    if (!slot.equipment.length) return [];
    const wearer = guide.steps.find(u=>u.characterId===slot.id)!;
    const craftable = slot.equipment.filter(e=>recipes.has(e.item));
    const picked = craftable.find(e=>e.champion===preferred?.champion && e.item===preferred.item);
    const choice = picked ?? craftable[0];
    return choice ? [{champion:slot.id,item:choice.item,instanceId:wearer.instanceId}] : [];
  });
  return examples.sort((a,b)=>Number(b.champion===preferred?.champion)-Number(a.champion===preferred?.champion));
}

export function readMatch():Match|undefined {
  try {
    const value = JSON.parse(localStorage.getItem(matchKey) ?? 'null');
    if (!value || ![0,1,2].includes(value.stage)) return;
    const plan = matchPlan(value.id,value.preferred);
    if (!plan || !Array.isArray(value.bought) || !Array.isArray(value.crafted)) return;
    const picked = plan.gear.find(e=>e.champion===value.preferred?.champion && e.item===value.preferred.item);
    const preferred = picked && {champion:picked.champion,item:picked.item};
    return {
      id:value.id, stage:value.stage, preferred, flipped:value.flipped===true,
      layouts:readLayouts(value.layouts,plan.sizes),
      bought:plan.units.map(u=>u.instanceId).filter(key=>value.bought.includes(key)),
      // Older trials saved a champion ID for each unambiguous wearer.
      crafted:plan.gear.filter(e=>value.crafted.includes(e.key) ||
        (value.crafted.includes(e.champion) && plan.gear.filter(g=>g.champion===e.champion).length===1)).map(e=>e.key),
    };
  } catch { return; }
}
