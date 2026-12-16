import { useMemo, useState } from 'react';
import { assess, budget, exampleState, importable, scenarios, similarBoards, spendingPlan, validTargets, type Lesson, type Situation } from '../coach';
import { champions, guideTitle, items, name } from '../guide-index';
import library from '../guide-library.json';
import { xpToNext } from '../shop-model';
import { levelPath, rounds, type LevelPath } from '../level-path';
import { fieldSlots, gateFor, guideRelease, shopRestriction } from '../set19-guide';
import { availableShop } from '../practice-market';
import type { DeckInput } from '../types';
import { ShopSimulator } from './ShopSimulator';
import { LevelGuide } from './LevelGuide';
import { Modal } from './Modal';
import { Board } from './Board';
import { Portrait } from './Portrait';
import { PracticeBoard } from './PracticeBoard';
import './coaching-lab.css';

function NumberField({label,value,min=0,max=999,change}:{label:string;value:number;min?:number;max?:number;change:(n:number)=>void}) {
  const [blank,clear]=useState(false);
  return <label>{label}<input type="number" min={min} max={max} step={1} value={blank?'':value}
    onBlur={()=>clear(false)}
    onChange={e=>{
      const n=e.currentTarget.valueAsNumber;
      clear(!e.currentTarget.value);
      if (Number.isInteger(n) && n>=min && n<=max) change(n);
    }}/></label>;
}

function Choices({state,path}:{state:Situation;path:LevelPath}) {
  const [purchase,reserve]=useState(4);
  const [remaining,setRemaining]=useState(Math.min(12,xpToNext[state.level] ?? 0));
  const xp=4*Math.ceil(remaining/4);
  const [rolls,setRolls]=useState(5);
  const plan=spendingPlan(state,purchase,rolls);
  const held=[...state.units.map(u=>u.characterId),...availableShop(state)];
  const lock=held.includes(path.core)?undefined:shopRestriction(path.core,state.level,held,state.assumeDisputed);
  const options=[
    {text:'저축',rolls:0,xp:0,buy:0,why:'이자를 지켜요. 다음 패배의 피해는 감수해요.'},
    {text:'리롤',rolls,xp:0,buy:purchase,why:lock?`핵심 제외 · ${lock}. 일반 기물 비용만 비교해요.`:'앞줄·뒷줄 중 먼저 무너지는 쪽을 비교해요. 예산을 다 쓰면 멈춰요.'},
    ...(state.level<10?[{text:'레벨업',rolls:0,xp,buy:purchase,why:'새 자리를 바로 채울 때 유리해요. 남는 리롤 비용은 줄어요.'}]:[]),
  ];
  return <section className="lab-card lab-choices" aria-label="경제 선택 비교">
    {!state.round ? <p>조건 편집에서 스테이지를 고르면 연습 상점이 열려요.</p> :
      !plan ? <p>1레벨·도입·공동 선택이나 특수 규칙에서는 일반 상점 비용을 계산하지 않아요.</p> : <>
      <h2>연습 한도 · {plan.reserve}골드 남기기</h2>
      <p className="lab-cap">{plan.canBuy?`구매 ${purchase}골드 · 리롤 ${plan.rolls}회까지 (${plan.spend}골드)`:'이번엔 저축 · 유료 리롤 멈추기'}</p>
      <details className="lab-economy"><summary>골드 · 레벨업 · 리롤 확률 계산</summary>
      <div className="lab-fields">
      <small>같은 피해 한 번에 탈락하면 0, 두 번이면 10, 체력 30 이하도 10, 2연패부터 20, 2연승부터 50, 그 외 30골드를 남기는 연습이에요. 아래 계산은 남길 골드 제한을 풀고 비교해요.</small>
      <div className="lab-inputs">
        <NumberField label="구매 예산" value={purchase} change={reserve}/>
        <NumberField label="리롤 횟수" value={rolls} change={setRolls} max={99}/>
        {state.level<10 && <NumberField label="남은 경험치" value={remaining} min={1} max={xpToNext[state.level]} change={setRemaining}/>}
      </div>
      {state.level<10 && <small>{state.level}→{state.level+1}레벨 · 총 {xpToNext[state.level]} XP 중 {remaining} XP가 남았다면 지금 {xp}골드 (4 XP 단위). 자연 경험치 2를 받은 뒤라면 {Math.ceil(Math.max(0,remaining-2)/4)*4}골드예요.</small>}
      <div className="lab-options">{options.map(o=>{
        const result=budget(state,o.buy,o.rolls,o.xp)!;
        return <article key={o.text} data-short={result.balance<0}>
          <h3>{o.text} · {result.spent}골드</h3>
          {result.balance<0 ? <strong>{-result.balance}골드 부족</strong> :
            <><strong>잔액 {result.balance} · 이자 {result.interest}</strong><p>저축 대비 이자 −{result.loss}</p></>}
          <p>{o.why}</p>
        </article>;
      })}</div>
      <small>일반 리롤 2골드, 10골드당 이자 1(최대 5). 저축 외에는 구매 예산을 전액 쓰는 가정이에요. 레벨업 안은 추가 리롤 전 잔액이며 연승 수입·판매금은 제외해요.</small>
      <details className="lab-odds"><summary>리롤 성공 확률 비교</summary>
        <ShopSimulator gold={state.gold} level={state.level} target={path.core} maxRolls={rolls} purchaseBudget={purchase} xp={xp} units={state.units} shop={availableShop(state)} assumeDisputed={state.assumeDisputed}/>
      </details>
      </div>
      </details>
    </>}
  </section>;
}

function TransitionGuide({candidate:c,state,close,levels}:{
  candidate:ReturnType<typeof similarBoards>[number];state:Situation;close:()=>void;levels:()=>void;
}) {
  const [before,compare]=useState(false);
  return <Modal className="level-guide lab-transition" title="현재 전장 → 전환 목표" onClose={close}>
    <div className="level-caption"><strong>{guideTitle(c.guide)}</strong><b>추가 {c.cost}골드</b></div>
    <div className="level-columns">
      <section className="level-actions">
        <p>{c.risk}</p>
        <ol className="level-tasks">{c.rows.map((text,i)=><li key={i}>
          <span className="level-number">{i+1}</span>{text}
        </li>)}</ol>
        <details>
          <summary>구매비 · 교체 · 등장 조건</summary>
          <p>미보유 1성 {c.missing.length}명 · {c.cost}골드. 레벨업·리롤 제외.</p>
          {c.economy && c.economy.balance>=0 && <p>구매 후 잔액 {c.economy.balance} · 이자 {c.economy.interest}</p>}
          {c.afterSale && <p>교체 기물 판매 가정 +{c.afterSale.refund}골드 → {c.afterSale.balance<0?
            `${-c.afterSale.balance}골드 부족`:`잔액 ${c.afterSale.balance} · 이자 ${c.afterSale.interest}`}</p>}
          {c.blocked.map((line,i)=><p key={i}>{line}</p>)}
        </details>
      </section>
      <section className="level-formation" aria-label="전환 전후">
        <header><b>{before?'현재 전장':'목표 배치 예시'}</b>
          <button aria-pressed={before} onClick={()=>compare(!before)}>{before?'목표 보기':'현재 전장 보기'}</button></header>
        <div className="level-arena">
          <Board readonly units={before?state.units:c.guide.steps} champions={champions} items={items}/>
        </div>
      </section>
      <button className="button" onClick={levels}>1레벨부터 빌드업 보기</button>
    </div>
  </Modal>;
}

type LabProps={lesson?:Lesson;draft?:DeckInput;recorded?:Situation;onReturn?:()=>void};
export function CoachingLab(props:LabProps) {
  if (library.catalog.releaseId!==guideRelease) return <p role="status">이 버전은 연습 규칙을 검수하고 있어요.</p>;
  return <Lab {...props}/>;
}

function Lab({lesson,draft,recorded,onReturn}:LabProps) {
  const [id,choose]=useState(lesson?.id ?? 'starter');
  const preferred=id===lesson?.id ? lesson.preferred : undefined;
  const [state,set]=useState(()=>{
    if (recorded) return recorded;
    const path=levelPath(id,preferred,lesson?.conditional)!;
    return lesson?{...exampleState(path,0,lesson.level),round:lesson.round ?? ''}:exampleState(path,0);
  });
  const conditional=!!state.assumeDisputed;
  const path=useMemo(()=>levelPath(id,preferred,conditional)!,[id,preferred,conditional]);
  const [preset,mark]=useState(lesson || recorded ? -1 : 0);
  const [preview,open]=useState('');
  const [transition,showTransition]=useState('');
  const result=assess(path,state);
  const similar=useMemo(()=>similarBoards(state,id),[state,id]);
  const candidate=similar.find(c=>c.guide.deck.id===transition);
  const current=rounds.find(r=>r.id===state.round);
  const shop=availableShop(state);
  const needed=result.diff.missing.filter(id=>gateFor(id) && !(conditional && gateFor(id)?.disputed) && !shop.includes(id));
  function update(patch:Partial<Situation>) {
    mark(-1);
    const next={...state,...patch};
    if (state.round!==next.round || state.effect!==next.effect || state.level!==next.level) next.shop=[];
    else if (next.shop && !patch.shop && (patch.units || state.assumeDisputed!==next.assumeDisputed)) next.shop=availableShop(next);
    set(next);
  }
  function selectDeck(id:string) {
    choose(id);
    mark(-1);
  }
  return <main className="lab-page">
    <header className="lab-title">
      <div className="lab-row"><div><h1>상황 연습</h1><small>경기 전후 · 세트 19 가상 전장</small></div>
        {onReturn && <button className="button compact" onClick={onReturn}>공략으로</button>}
      </div>
      <div className="lab-row">
        <select aria-label="연습 목표 덱" value={id} onChange={e=>selectDeck(e.target.value)}>
          <option value="starter">입문 · 나르와 올라프</option>
          {validTargets.map((g,i)=><option key={g.deck.id} value={g.deck.id}>{i+1}. {guideTitle(g)} · {g.steps.length}명</option>)}
        </select>
        <button className="button" onClick={()=>open(id)}>레벨별 빌드업</button>
      </div>
    </header>
    {recorded && <div className="lab-row">
      <p>{recorded.round} 사후 연습 · 연승패와 피해는 0 가정{recorded.effect!=='normal' && ' · 증강 기록으로 계산 중지'}</p>
      <button className="button compact" onClick={()=>{set(recorded);mark(-1);}}>기록한 상황으로 초기화</button>
    </div>}
    <div className="lab-presets" role="group" aria-label="연습 상황 예시">
      {scenarios.map((s,i)=><button key={s.label} aria-pressed={i===preset} onClick={()=>{set(exampleState(path,i));mark(i);}}>
        {s.label}<small>체력 {s.hp} · {s.gold}골드</small>
      </button>)}
    </div>
    <div className="lab-columns">
      <div>
        <details className="lab-card lab-settings">
          <summary>조건 편집 · {current?.id ?? '스테이지 선택'} · {state.level}레벨 · 체력 {state.hp} · {state.gold}골드{conditional && ' · 해금 가정'}</summary>
          <div className="lab-fields">
          <div className="lab-inputs">
            <label>스테이지<select aria-label="스테이지" value={state.round} onChange={e=>update({round:e.target.value})}>
              <option value="" disabled>스테이지 선택</option>
              {rounds.map(r=><option key={r.id} value={r.id}>{r.id} · {r.kind}</option>)}
            </select></label>
            <label>레벨<select aria-label="레벨" value={state.level} onChange={e=>update({level:Number(e.target.value)})}>
              {path.steps.map(s=><option key={s.level} disabled={s.level<result.used} value={s.level}>{s.level}레벨</option>)}
            </select></label>
            <NumberField label="보유 골드" value={state.gold} change={gold=>update({gold})}/>
            <NumberField label="남은 체력" value={state.hp} min={1} max={200} change={hp=>update({hp})}/>
            <label>연속 결과<select value={state.streak} onChange={e=>update({streak:Number(e.target.value)})}>
              {Array.from({length:21},(_,i)=>i-10).map(n=><option key={n} value={n}>{n===0?'없음':`${Math.abs(n)}${n>0?'연승':'연패'}`}</option>)}
            </select></label>
            <NumberField label="직전 패배 피해" value={state.damage} max={200} change={damage=>update({damage})}/>
          </div>
          <div className="lab-row">
            <select aria-label="증강과 특수 규칙" value={state.effect} onChange={e=>update({effect:e.target.value as Situation['effect']})}>
              <option value="normal">기본 경제 · 상점</option><option value="economy">경제·리롤 증강</option><option value="special">특수 상점·기타 효과</option>
            </select>
            <label className="lab-disputed"><input type="checkbox" checked={conditional} onChange={e=>update({assumeDisputed:e.target.checked})}/>
              자료 불일치 4명 해금 가정 · 나서스, 레나타 글라스크, 신드라, 갈리오</label>
            {draft?.releaseId===guideRelease && importable(draft.units) && <button className="button compact"
              onClick={()=>update({units:draft.units.map(u=>({...u,itemIds:[...u.itemIds],edited:true})),loose:[],shop:[],level:Math.max(state.level,fieldSlots(draft.units))})}>팀 빌더 복사</button>}
          </div>
          <small>레벨과 스테이지는 독립된 가정이에요. 레벨을 낮추려면 전장의 기물을 먼저 빼세요. 상황 예시를 누르면 입력이 바뀌어요.</small>
          </div>
        </details>
        <PracticeBoard state={state} target={path.core} update={update}/>
      </div>
      <div>
        <section className="lab-card lab-advice" aria-label="상황 분석">
          <header><h2>{result.headline}</h2><b>{path.style}</b></header>
          <p className="lab-task">{result.goal}</p>
          <details><summary>이유 · 특성 · 부족한 기물</summary>
            <p>{path.title} · 핵심 예시 {name(path.core)} · 명단 {result.diff.retained.length}/{path.units.length}명 보유</p>
            <ul>{result.reasons.map(line=><li key={line}>{line}</li>)}</ul>
            <p>전장 공통 특성 인원 · {result.groups.map(g=>`${g.label} ${g.count}명`).join(' / ') || '없음'} (발동 단계 제외)</p>
            <p>보관함 재료로 만들 수 있는 각각의 예 · {result.componentPairs.map(id=>items.get(id)!.name).join(' / ') || '없음'}</p>
            <p>목표까지 {result.diff.cost}골드 · {result.diff.missing.map(name).join(' · ') || '전원 보유'}</p>
            {!!needed.length && <p>별도 해금 확인 · {needed.map(name).join(' · ')}</p>}
            <p>1성 한 장씩의 표시 가격만 더했어요. 해금·판매·리롤·특수 상점은 별도예요.</p>
          </details>
        </section>
        <Choices key={state.level} state={state} path={path}/>
        <section className="lab-card lab-switch">
          <h2>전환 후보 · {similar.length}개</h2>
          {!similar.length && <p>겹치는 목표가 없어요. 기물이나 완성 장비를 입력해 보세요.</p>}
          {similar.map(c=><article key={c.guide.deck.id}>
            <header><strong>{guideTitle(c.guide)}</strong><b>추가 {c.cost}골드</b></header>
            <p>{c.risk}{c.economy && c.economy.balance>=0 && ` · 잔액 ${c.economy.balance} · 이자 ${c.economy.interest}`}</p>
            {!!c.offered.length && <p className="lab-offer">상점 일치 · {c.offered.map(name).join(' · ')} ({c.shopCost}골드)</p>}
            <details><summary>보유 {c.retained.length}/{c.guide.steps.length}명 · 장비 {c.matched.length}종 일치</summary>
            <div className="lab-row">
              {c.guide.steps.map(u=><span key={u.instanceId} title={name(u.characterId)}><Portrait entry={champions.get(u.characterId)}/></span>)}
            </div>
            <p>최종 관측 {c.guide.deck.sampleBoards}회</p>
            <p>부족 · {c.missing.map(name).join(', ') || '없음'}</p>
            {c.afterSale && <p>전장 교체 · {c.afterSale.exits.map(u=>name(u.characterId)).join(' · ')} 판매 가정 +{c.afterSale.refund}골드 → {c.afterSale.balance<0?
              `${-c.afterSale.balance}골드 부족`:`잔액 ${c.afterSale.balance} · 이자 ${c.afterSale.interest}`}</p>}
            {c.blocked.length>0 && <details><summary>등장 조건 {c.blocked.length}명</summary>
              {c.blocked.map((reason,i)=><p key={i}>{reason}</p>)}</details>}
            </details>
            <div className="lab-row"><button className="button compact" onClick={()=>showTransition(c.guide.deck.id)}>과정 보기</button>
              <button className="button compact" onClick={()=>selectDeck(c.guide.deck.id)}>목표로 비교</button></div>
          </article>)}
          <small>{similar.some(c=>c.learned>0)?'AI 기물 조합과 보유 조건 반영':'보유 조건 기준'} · 추가 비용은 미보유 1성 합계. 판매금·경험치·리롤 제외.</small>
        </section>
      </div>
    </div>
    {candidate && <TransitionGuide candidate={candidate} state={state} close={()=>showTransition('')}
      levels={()=>{open(transition);showTransition('');}}/>}
    {preview && <div className="beginner"><LevelGuide id={preview} preferred={preview===id?preferred:undefined} initialLevel={preview===id?state.level:1} initialConditional={preview===id && conditional}
      initialRound={state.round} onClose={()=>open('')}/></div>}
  </main>;
}
