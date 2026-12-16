import library from './guide-library.json';
import { gateFor, guideRelease } from './set19-guide';

export const starCopies = [1, 3, 9] as const;
export const shopSize = 5;
export const rerollCost = 2;
// Patch history and the 19.1 reference table are scenarios, never live defaults.
// In particular the published level 7 changes disagree. See docs/set19-evidence.md.
const rates:Record<number,number[]>={
  2:[100,0,0,0,0],3:[75,25,0,0,0],4:[55,30,15,0,0],5:[45,33,20,2,0],
  6:[30,40,25,5,0],7:[19,30,40,10,1],8:[15,20,32,30,3],9:[10,17,25,33,15],10:[5,10,20,40,25],
};
const alternateSeven=[16,30,43,10,1];
export const nominalCopies=[0,30,25,18,10,9];
export const xpToNext=[0,0,2,6,10,20,36,60,68,68];
export function rateScenarios(level:number,cost:number) {
  const pair=(alternate:boolean)=>{
    const read=(n:number)=>(alternate && n===7?alternateSeven:rates[n])?.[cost-1];
    return {current:read(level),next:read(level+1)};
  };
  const first=pair(false),second=pair(true);
  return first.current!==second.current || first.next!==second.next ? [first,second] : [first];
}
// Input/compute bounds, not estimates of the size of any in-game pool.
export const shopLimits = { gold: 10_000, level: 10, owned: 9, pool: 1_000_000, percent: 100 };

export function validShopValue(field: keyof typeof shopLimits, value: number) {
  if (!Number.isFinite(value) || value < 0 || value > shopLimits[field]) return false;
  if (field === 'percent') return Number(value.toFixed(2)) === value;
  return Number.isInteger(value) && (field !== 'level' || value >= 1);
}

export const shopUnits = new Map(library.catalog.champions
  .filter(unit => library.catalog.releaseId === guideRelease && [1, 2, 3, 4, 5].includes(unit.cost))
  .map(unit => [unit.id, { cost: unit.cost, gate: gateFor(unit.id) }] as const));

export type ShopInput = {
  gold: number;
  level: number;
  target: string;
  unlocked?: boolean;
  guaranteedFirst?: boolean; // Rightmost cell in the first paid refresh after a single unlock.
  stars: number;
  owned: number;
  tierPool: number; // Includes targetPool; both already exclude all owned copies.
  targetPool: number;
  tierPercent: number;
  levelUpCost?: number; // Omit for the current level. Zero means a free level-up.
  maxRolls?: number;
  purchaseBudget?: number;
};

export type ShopResult =
  | { probability: null; note: string }
  | { probability: number; certain: boolean; needed: number; purchaseCost: number; rerolls: number; note?: string };

function choose(n: number, k: number) {
  if (k > n) return 0;
  let result = 1;
  for (let i = 1; i <= k; i++) result = result * (n - i + 1) / i;
  return result;
}

// Independent tier rolls, then a sample without replacement from that tier.
// If it runs out, further slots cannot yield more copies from the same pool.
function oneShop(pool: number, targets: number, rate: number, size=shopSize) {
  const hits = Array<number>(size + 1).fill(0);
  for (let slots = 0; slots <= size; slots++) {
    const weight = choose(size, slots) * rate ** slots * (1 - rate) ** (size - slots);
    const draws = Math.min(slots, pool);
    const total = choose(pool, draws);
    for (let count = 0; count <= draws; count++) {
      hits[count] += weight * choose(targets, count) * choose(pool - targets, draws - count) / total;
    }
  }
  return hits;
}

function completionChance(input: ShopInput, needed: number, rerolls: number) {
  const { tierPool, targetPool, tierPercent } = input;
  // Only purchases stay out of the next shop. Success is an absorbing state.
  const transitions = Array.from({ length: needed }, (_, bought) =>
    oneShop(tierPool - bought, targetPool - bought, tierPercent / 100));
  const mass = Array<number>(needed + 1).fill(0);
  if (input.guaranteedFirst) {
    const others=oneShop(tierPool-1,targetPool-1,tierPercent/100,shopSize-1);
    for (const [hits,chance] of others.entries()) mass[Math.min(needed,1+hits)]+=chance;
  } else mass[0] = 1;
  for (let roll = input.guaranteedFirst?1:0; roll < rerolls; roll++) {
    // Descending order prevents purchases from advancing twice in one shop.
    for (let bought = needed - 1; bought >= 0; bought--) {
      const before = mass[bought];
      mass[bought] = 0;
      for (const [hits, chance] of transitions[bought].entries()) {
        mass[Math.min(needed, bought + hits)] += before * chance;
      }
    }
  }
  return Math.min(1, mass[needed]);
}

export function simulateShop(input: ShopInput): ShopResult {
  const { gold, level, target, stars, owned, tierPool, targetPool, tierPercent, levelUpCost = 0 } = input;
  const unit = shopUnits.get(target);
  if (!unit) return { probability: null, note: '일반 비용 기물만 계산해요.' };
  const shopLevel = input.levelUpCost === undefined ? level : level + 1;
  if (!validShopValue('level', level) || !validShopValue('level', shopLevel)
      || (input.maxRolls !== undefined && !validShopValue('gold',input.maxRolls))
      || (input.purchaseBudget !== undefined && !validShopValue('gold',input.purchaseBudget))
      || !validShopValue('gold', gold) || !validShopValue('gold', levelUpCost)
      || !Number.isInteger(stars) || stars < 1 || stars > starCopies.length
      || !validShopValue('owned', owned) || !validShopValue('percent', tierPercent)
      || !validShopValue('pool', tierPool) || !validShopValue('pool', targetPool) || targetPool > tierPool) {
    return { probability: null, note: '입력 범위를 확인해 주세요.' };
  }
  if (unit.gate && (input.unlocked !== true || shopLevel < (unit.gate.level ?? 1))) {
    return { probability: null, note: '해금 조건 미충족' };
  }
  if (input.guaranteedFirst && (!unit.gate || unit.gate.disputed || owned!==0)) {
    return { probability:null,note:'첫 해금 직후의 미보유 기물만 보장 칸을 가정할 수 있어요.' };
  }

  const needed = Math.max(0, starCopies[stars - 1] - owned);
  const purchaseCost = needed * unit.cost;
  const budget = gold - levelUpCost - Math.max(input.purchaseBudget ?? 0,purchaseCost);
  const overLimit = purchaseCost > (input.purchaseBudget ?? Infinity);
  const rerolls = needed && !overLimit ? Math.min(input.maxRolls ?? Infinity,Math.max(0, Math.floor(budget / rerollCost))) : 0;
  const plan = { needed, purchaseCost, rerolls };
  if (!needed) return { ...plan, probability: 1, certain: true, note: '이미 목표 달성' };
  const impossible = (note: string) => ({ ...plan, probability: 0, certain: false, note });
  if (gold < levelUpCost) return impossible('레벨업 비용 부족');
  if (overLimit) return impossible('위의 구매 예산을 늘려 주세요.');
  if (budget < 0) return impossible('구매비 부족');
  if (!rerolls) return impossible(input.maxRolls===0?'리롤 한도 0회':'리롤 비용 부족');
  if (input.guaranteedFirst && !targetPool) return {probability:null,note:'공동 풀 소진 시 보장 규칙 미확인'};
  if (targetPool < needed) return impossible(`목표 풀 ${needed - targetPool}장 부족`);
  if (input.guaranteedFirst && needed===1) return {...plan,probability:1,certain:true,note:'첫 상점 보장 가정'};
  if (!tierPercent) return impossible('등급 등장률 0%');
  if (rerolls * shopSize < needed) return impossible('상점 칸 부족');

  // Distinguish a mathematical guarantee from a probability rounded to 1.
  const minHits = Math.max(0, shopSize - (tierPool - targetPool));
  const guaranteedExtra = input.guaranteedFirst && !minHits ? 1 : 0;
  const certain = tierPercent === 100 && rerolls * minHits + guaranteedExtra >= needed;
  return { ...plan, certain, probability: certain ? 1 : completionChance(input, needed, rerolls) };
}
