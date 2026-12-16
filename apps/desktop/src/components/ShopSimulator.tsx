import { useId, useState } from 'react';
import { champions, name } from '../guide-index';
import { conflictsWith } from '../set19-guide';
import type { DeckUnit } from '../types';
import {
  nominalCopies, rateScenarios, rerollCost, shopLimits, shopSize, shopUnits, simulateShop, starCopies, validShopValue, type ShopResult,
} from '../shop-model';
import './shop-simulator.css';

type Props = { gold: number; level: number; target: string; maxRolls:number; purchaseBudget:number; xp:number; units:DeckUnit[]; shop:string[]; assumeDisputed?:boolean };
const choices = [...shopUnits.keys()].sort((a, b) => name(a).localeCompare(name(b), 'ko'));
const fields = {
  owned: 'owned', current: 'percent', next: 'percent', tierPool: 'pool', targetPool: 'pool',
} as const;
type Field = keyof typeof fields;

function percent(probability: number, certain: boolean) {
  if (certain) return '100%';
  if (probability === 0) return '0%';
  if (probability < 0.0001) return '0.01% 미만';
  if (probability > 0.9999) return '99.99% 초과';
  return probability.toLocaleString('ko-KR', { style: 'percent', maximumFractionDigits: 2 });
}

function Outcome({ title, result }: { title: string; result?: ShopResult }) {
  return <div className="shop-sim-outcome">
    <b>{title}</b>
    {!result || result.probability === null ? <span>{result?.note ?? '가정 입력 대기'}</span> : <>
      <strong>{percent(result.probability, result.certain)}</strong>
      <div className="shop-sim-track" aria-hidden="true"><div style={{ width: `${result.probability * 100}%` }}/></div>
      <span>리롤 최대 {result.rerolls.toLocaleString('ko-KR')}회</span>
      {result.note && <span className="shop-sim-caution">{result.note}</span>}
    </>}
  </div>;
}

function Assumptions({ gold, level, target, xp, maxRolls, purchaseBudget, units, shop, assumeDisputed }: Props) {
  const id = useId();
  const [stars, setStars] = useState(0);
  const [confirmed, setUnlocked] = useState(false);
  const [guaranteedFirst,guarantee]=useState(false);
  const [values, setValues] = useState<Partial<Record<Field, string>>>({});
  const unit = shopUnits.get(target);
  const count=units.filter(u=>u.characterId===target).reduce((sum,u)=>sum+starCopies[u.starLevel-1],0);
  const tierCount=units.filter(u=>shopUnits.get(u.characterId)?.cost===unit?.cost)
    .reduce((sum,u)=>sum+starCopies[u.starLevel-1],0);
  const [basis,setBasis]=useState({count,tierCount});
  // Do not reuse a pool supplied for a different inventory. Trading even a
  // non-target at this cost changes the denominator of every draw.
  if (basis.count!==count || basis.tierCount!==tierCount) {
    setBasis({count,tierCount});
    setValues({...values,tierPool:undefined,...(basis.count!==count && {
      owned:String(count),targetPool:undefined,
    })});
    if (basis.count!==count) guarantee(false);
  }
  if (!unit) return <p>특수 비용은 제외해요. 1~5골드 기물을 선택해 주세요.</p>;
  if (conflictsWith(target,[...units.map(u=>u.characterId),...shop])) return <p>다른 아칼리가 있어 동시에 해금할 수 없어요.</p>;

  const { cost, gate } = unit;
  const unlocked=gate?.disputed?!!assumeDisputed:confirmed;
  const canLevel = level < shopLimits.level;
  const minimum = gate?.level ?? 1;
  const canUnlock = Math.min(level + 1, shopLimits.level) >= minimum;
  const currentLocked = level < minimum;
  const references=rateScenarios(level,cost);

  function read(key: Field) {
    const raw = values[key] ?? '';
    const pattern = fields[key] === 'percent' ? /^(?:\d+|\d*\.\d{1,2})$/ : /^\d+$/;
    return pattern.test(raw) && validShopValue(fields[key], Number(raw)) ? Number(raw) : null;
  }

  const owned = read('owned');
  const needed = stars && owned !== null ? Math.max(0, starCopies[stars - 1] - owned) : null;
  const tierPool = read('tierPool');
  const targetPool = read('targetPool');
  const mismatched = tierPool !== null && targetPool !== null && targetPool > tierPool;
  const exceedsStock = targetPool!==null && owned!==null && targetPool+owned>nominalCopies[cost];

  function field(key: Field, label: string) {
    const kind = fields[key];
    const raw = values[key] ?? '';
    let error = '';
    if (raw && read(key) === null) {
      error = kind === 'percent' ? '0~100, 소수 둘째 자리까지' : `0~${shopLimits[kind].toLocaleString('ko-KR')} 사이 정수`;
    } else if (key === 'targetPool' && mismatched) error = '총 남은 풀보다 많아요.';
    else if (key === 'targetPool' && exceedsStock) error = `보유분을 합쳐 일반 재고 ${nominalCopies[cost]}장을 초과해요.`;
    return <label>{label}
      <input type="text" aria-label={label} inputMode={kind === 'percent' ? 'decimal' : 'numeric'} autoComplete="off"
        value={raw} onChange={event => setValues({ ...values, [key]: event.currentTarget.value })}
        aria-invalid={!!error} aria-describedby={error ? `${id}-${key}` : undefined}/>
      {error && <small className="shop-sim-error" id={`${id}-${key}`}>{error}</small>}
    </label>;
  }

  function estimate(next: boolean): ShopResult | undefined {
    const tierPercent = read(next ? 'next' : 'current');
    const levelUpCost = next ? xp : undefined;
    if (!stars || owned === null || tierPool === null || targetPool === null || mismatched || exceedsStock
        || tierPercent === null) return;
    return simulateShop({ gold, level, target, unlocked, stars, owned, tierPool, targetPool, tierPercent, levelUpCost,maxRolls,purchaseBudget,guaranteedFirst });
  }

  return <>
    {gate && <div className="shop-sim-gate">
      <b>상점 해금 조건{gate.level && ` · ${gate.level}레벨 이상`}</b>
      <p>{gate.hint} {gate.disputed && '자료가 엇갈려 해금 여부를 직접 확인해야 해요.'}</p>
      {gate.disputed && canUnlock ? <p>{unlocked?'조건 편집에서 해금을 가정했어요.':'조건 편집에서 자료 불일치 4명 해금 가정을 선택하세요.'}</p> :
      canUnlock ? <label><input type="checkbox" checked={unlocked} onChange={e => {setUnlocked(e.currentTarget.checked);guarantee(false);}}/>
        해금 조건을 충족했다고 가정</label> : <p>비교할 레벨이 모두 해금 기준보다 낮아요.</p>}
      {unlocked && !gate.disputed && <label><input type="checkbox" checked={guaranteedFirst} onChange={e=>guarantee(e.currentTarget.checked)}/>
        단일 해금 직후 첫 유료 상점에 한 장 보장</label>}
      {unlocked && <p>미구매 시 통상 확률의 20%까지 감소할 수 있고, 일부 4·5단계는 3장 보유 후에도 보정돼요. 아래는 이 보정을 제외한 균등 추첨 가정이에요.</p>}
    </div>}
    {(!gate || (canUnlock && unlocked)) && <>
      <div className="shop-sim-stars" role="group" aria-label="목표 성급">
        {starCopies.map((count, index) => <button key={count} type="button" aria-pressed={stars === index + 1}
          onClick={() => setStars(index + 1)}>{index + 1}성 <span>· {count}장</span></button>)}
      </div>
      <div className="shop-sim-pair">
        {field('owned', '보유 장수 (1성 기준)')}
        {canLevel && <p>레벨업 지출 {xp}골드<br/>위 조건에서 변경해요.</p>}
      </div>
      {count<=shopLimits.owned && <button type="button" className="shop-fill" onClick={()=>setValues({...values,owned:String(count)})}>
        전장·대기석 {count}장 적용</button>}
      <p className="shop-sim-budget" role="status">
        {needed === null ? '목표 성급을 고르고 보유 장수를 입력해 주세요.' : needed === 0
          ? `이미 ${stars}성에 필요한 장수를 모았어요.` : `추가 ${needed}장 필요 · 구매비 ${needed * cost}골드`}
      </p>
      {needed !== 0 && <>
        <div className="shop-sim-group" role="status" aria-atomic="true">
          <b>같은 리롤 한도에서 목표 성급을 완성할 확률</b>
          <div className="shop-sim-pair">
            <Outcome title={`현재 ${level}레벨`} result={currentLocked
              ? { probability: null, note: '해금 레벨 미달' } : estimate(false)}/>
            {canLevel && <Outcome title={`레벨업 후 ${level + 1}레벨`} result={estimate(true)}/>}
          </div>
        </div>
        <div className="shop-sim-group">
          <b>한 칸에 {cost}골드 등급이 나올 확률</b>
          <p>세트 19.1 참고표 가정 · 직접 바꿀 수 있어요.{references.length>1 && ' 7레벨은 Riot 변경 이력과 공개 표가 달라 두 값을 비교해 보세요.'}</p>
          <div className="shop-sim-pair">{references.map(({current,next},i)=>
            <button type="button" className="shop-fill" key={i} onClick={()=>setValues({...values,current:String(current),next:canLevel?String(next):''})}>
              {current}%{canLevel && ` → ${next}%`} 적용</button>)}</div>
          <div className="shop-sim-pair">
            {!currentLocked && field('current', `현재 ${level}레벨 등장률 (%)`)}
            {canLevel && field('next', '레벨업 후 등장률 (%)')}
          </div>
          {!canLevel && <p>이 도구는 {shopLimits.level}레벨까지 계산해요.</p>}
        </div>
        <div className="shop-sim-group">
          <b>{cost}골드 등급 공동 풀</b>
          <p>{name(target)} 기본 {nominalCopies[cost]}장. 보유분과 해금 전 재고를 뺀 장수를 입력하세요. 같은 등급을 사고팔면 남은 풀을 다시 입력해요.</p>
          <div className="shop-sim-pair">
            {field('tierPool', '총 남은 풀 (장)')}
            {field('targetPool', '목표 남은 풀 (장)')}
          </div>
        </div>
      </>}
    </>}
  </>;
}

function TargetPicker(props: Props) {
  const { level, target }=props;
  const [selected, setSelected] = useState(target);
  if (!choices.length) return <p>이 세트의 상점 해금 조건을 확인할 수 없어요.</p>;
  return <>
    <label>목표 기물
      <select value={selected} onChange={event => setSelected(event.currentTarget.value)}>
        {!shopUnits.has(selected) && <option disabled value={selected}>
          {champions.has(selected) ? `${name(selected)} · 특수 비용` : '기물 선택'}
        </option>}
        {choices.map(id => <option key={id} value={id}>{name(id)} · {shopUnits.get(id)!.cost}골드</option>)}
      </select>
    </label>
    <Assumptions key={`${selected}:${level}`} {...props} target={selected}/>
  </>;
}

export function ShopSimulator(props: Props) {
  const { gold, level, target, maxRolls, purchaseBudget }=props;
  const valid = validShopValue('gold', gold) && validShopValue('level', level);
  return <section className="shop-simulator" aria-label="상점 리롤 연습">
    <div className="shop-sim-head">
      <h3>상점 리롤 연습</h3>
      {valid && <strong>{level}레벨 · {gold.toLocaleString('ko-KR')}골드</strong>}
    </div>
    <p>구매 예산 {purchaseBudget}골드 · 최대 {maxRolls}회. 레벨업 후에도 같은 한도에서 남는 골드만 사용해요.</p>
    {valid ? <TargetPicker key={target} {...props}/>
      : <p className="shop-sim-error" role="status">연습 범위는 1~{shopLimits.level}레벨, 0~{shopLimits.gold.toLocaleString('ko-KR')}골드의 정수예요.</p>}
    <p>직접 입력한 가정으로만 비교해요. 다른 사람의 구매·판매나 상점 잠금으로 공동 풀이 바뀌면 결과도 달라져요.</p>
    <details>
      <summary>{shopSize}칸 상점 계산 방식과 한계</summary>
      <ul>
        <li>구매비와 선택한 레벨업 비용을 먼저 빼고, 남은 골드로 회당 {rerollCost}골드씩 새로고침해요. 현재 상점과 무료 상점은 제외해요.</li>
        <li>칸마다 등급을 독립적으로 정하고, 같은 등급에서는 각 장을 같은 확률로 뽑아요. 같은 기물이 여러 장 나올 수 있지만 풀에 남은 장수까지만 뽑아요.</li>
        <li>목표 기물은 필요한 만큼 사고 나머지는 다음 상점 전에 풀에 돌려놓아요. 두 경우의 시작 풀은 같다고 가정해요.</li>
        <li>단일 해금 직후 옵션은 첫 유료 상점의 마지막 칸과 재고 1장을 먼저 확보해요. 동시 해금·특수 비용·증강·가중치 변화는 제외해요.</li>
        <li>근거: Riot 14.15·16.1·17.1·19.1 변경 기록, TFT Flow 19.1 표. 7레벨의 두 가정 중 첫 번째가 Riot 17.1 기록이에요. 현재 경기 실측값이 아니에요.</li>
        <li>계산 한도는 {shopLimits.gold.toLocaleString('ko-KR')}골드, 풀 {shopLimits.pool.toLocaleString('ko-KR')}장이에요. 실제 풀 크기를 뜻하지 않아요.</li>
      </ul>
    </details>
  </section>;
}
