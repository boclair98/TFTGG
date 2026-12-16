import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import library from '../guide-library.json';
import { champions, items, name, recipes, type GuideFocus } from '../guide-index';
import { isFront } from '../example-placement';
import { levelPath, price, rounds, temporary, type LevelPath } from '../level-path';
import { roundActions, roundPlan, type RoundActions } from '../round-plan';
import { fieldSlots, gateFor, memberships, type Gate } from '../set19-guide';
import type { DeckUnit } from '../types';
import { Modal } from './Modal';
import { Board } from './Board';
import { Portrait } from './Portrait';
import { Icon } from './Icon';
import { RoundBudget } from './RoundBudget';
import './level-guide.css';

type Step = LevelPath['steps'][number];
const names=(units:DeckUnit[])=>units.map(u=>name(u.characterId)).join(' · ');

function stepsToFollow(step:Step,turn?:RoundActions) {
  const rows:{text:string;units:DeckUnit[];item?:string;gold?:number}[]=[];
  function add(units:DeckUnit[],action:string,trade=0,prefix='') {
    if (units.length) rows.push({units,text:`${prefix}${names(units)} ${action}`,
      gold:trade*units.reduce((sum,u)=>sum+price(u.characterId),0)});
  }
  function addStop() {
    if (turn?.stop) rows.push({text:turn.stop,units:step.board.filter(u=>u.characterId===turn.rollTarget)});
  }
  if (turn) {
    rows.push({text:turn.action,units:[]});
    if (turn.collect) rows.push({text:turn.collect,units:[]});
    if (!turn.transition) {
      if (turn.preparation) rows.push({text:turn.preparation,units:[]});
      addStop();
      return rows;
    }
  }
  const purchase=turn?.opening ? step.board : turn ? turn.buy.filter(u=>u.characterId!==turn.rollTarget) : step.buy;
  const additions=turn?.opening ? step.board : step.add;
  if (step.level===1) add(step.board,isFront(step.board[0].characterId)?'앞줄에 놓기':'뒷줄에 놓기');
  const normal=purchase.filter(u=>!gateFor(u.characterId));
  const single=normal.length===1 && step.keep.some(u=>u.characterId===normal[0].characterId)
    ? '한 장 더 사기' : '없으면 한 장 사기';
  add(normal,turn ? normal.length>1?'중 없는 기물 사기':single : '사기',turn?.opening?0:-1);
  add(purchase.filter(u=>gateFor(u.characterId) && price(u.characterId)<=5), '해금 후 사기',-1);
  add(purchase.filter(u=>price(u.characterId)>5), '해금 후 직접 추가 · 거래 제외');
  addStop();
  if (turn?.opening) {
    add(step.reserve,'사서 대기석에 두기',-1);
  } else {
    add(step.out,'팔기',1,turn?'새 기물 확보 후 ':'');
    add(step.bench, '대기석에 두기');
    add(step.back, '대기석에서 꺼내기');
  }
  if (additions.length) {
    const lines=[true,false].flatMap(front=>{
      const units=additions.filter(u=>isFront(u.characterId)===front);
      return units.length ? [`${names(units)} ${front?'앞줄':'뒷줄'}`] : [];
    });
    rows.push({units:[...additions].sort((a,b)=>Number(isFront(b.characterId))-Number(isFront(a.characterId))),
      text:`${lines.join(' · ')} ${turn?.opening?'놓기':'배치'}`});
  }
  if (turn?.preparation) rows.push({text:turn.preparation,units:[]});
  for (const {unit,item} of step.equip) {
    rows.push({units:[unit],item,text:`${items.get(item)!.name} → ${name(unit.characterId)}`});
  }
  if (!rows.length) rows.push({units:[],text:'지금 배치 그대로 유지하기'});
  return rows;
}

function Checklist({step,paused,readOnly,turn}:{step:Step;paused?:string;readOnly:boolean;turn?:RoundActions}) {
  const [done,check]=useState<number[]>([]);
  const rows:ReturnType<typeof stepsToFollow>=paused?[{text:paused,units:[]}]:stepsToFollow(step,turn).filter(row=>!turn || !row.item);
  if (!rows.length) rows.push({text:'지금 배치 그대로 유지하기',units:[]});
  const current=rows.findIndex((_,i)=>!done.includes(i));
  return <ol className="level-tasks" aria-label={`${step.level}레벨 순서`}>
    {rows.map(({text,units,item,gold},i)=><li key={i}>
      <button disabled={readOnly} aria-pressed={readOnly?undefined:done.includes(i)} aria-current={!readOnly && current===i?'step':undefined}
        onClick={()=>check(list=>list.includes(i)?list.filter(n=>n!==i):[...list,i])}>
        <span className="level-number" aria-hidden="true">{!readOnly && done.includes(i)?<Icon name="check" size={16}/>:i+1}</span>
        <span className="level-icons">
          {item ? <Portrait entry={items.get(item)} eager/> :
            units.slice(0,2).map(u=><Portrait key={u.instanceId} entry={champions.get(u.characterId)} eager/>)}
        </span>
        <span>{text}</span>
        {!!gold && <b className="level-price">{gold>0?'+':'−'}{Math.abs(gold)}골드</b>}
      </button>
    </li>)}
  </ol>;
}

function Formation({step,path,previous,compare,paused}:{
  step:Step;path:LevelPath;previous:boolean;compare:(before:boolean)=>void;paused:boolean;
}) {
  const [focus,select]=useState('');
  const arena=useRef<HTMLDivElement>(null);
  const shown=previous ? path.steps[step.level-2] : step;
  const selected=shown.board.find(u=>u.instanceId===focus);
  useLayoutEffect(()=>{
    select('');
    if (previous || paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const animations:Animation[]=[];
    for (const {from,to,item} of step.transfers) {
      const source=arena.current?.querySelector(`[data-cell="${from.cell}"]`);
      const target=arena.current?.querySelector(`[data-cell="${to.cell}"]`)?.closest('.equipped-slot')?.querySelectorAll('.slot-equipment button')[to.itemIds.indexOf(item)];
      if (!source || !target) continue;
      // Both cell coordinates refer to the new grid, even if its height changed.
      const a=source.getBoundingClientRect(), b=target.getBoundingClientRect();
      const x=a.left+a.width/2-b.left-b.width/2, y=a.top+a.height/2-b.top-b.height/2;
      animations.push(target.animate([
        {transform:`translate(${x}px,${y}px) scale(1.4)`},
        {transform:`translate(${x/2}px,${y/2-22}px) scale(1.8)`,filter:'drop-shadow(0 0 7px #ffd677)'},
        {transform:'none'},
      ],{duration:570,delay:180,fill:'backwards',easing:'ease-in-out'}));
    }
    return ()=>animations.forEach(animation=>animation.cancel());
  },[step,previous,paused]);
  return <section className="level-formation" aria-label="배치 예시">
    <header>
      <b>{shown.level}레벨 배치</b>
      {step.level>1 && <button aria-pressed={previous} onClick={()=>compare(!previous)}>
        {previous?`변경 후 · ${step.level}레벨`:`변경 전 · ${step.level-1}레벨`}<Icon name="mirror" size={16}/>
      </button>}
    </header>
    <div ref={arena} className="level-arena">
      <Board units={shown.board} champions={champions} items={items} selectedId={selected?.instanceId ?? shown.add[0]?.instanceId}
        readonly beginner onCell={cell=>{
          const id=shown.board.find(u=>u.cell===cell)!.instanceId;
          select(focus===id?'':id);
        }}/>
    </div>
    {!paused && !!step.swaps.length && <div className="level-swaps" aria-label="교체 순서" key={`${step.level}:${previous}`}>
      {step.swaps.map(({from,to})=>{
        const transfer=step.transfers.find(m=>m.from===from);
        return <span key={from.instanceId}>
          <Portrait entry={champions.get(from.characterId)} eager/>{name(from.characterId)}
          {transfer && <span title={items.get(transfer.item)!.name}><Portrait entry={items.get(transfer.item)} eager/></span>}
          <Icon name="arrow" size={16}/><Portrait entry={champions.get(to.characterId)} eager/>{name(to.characterId)}
        </span>;
      })}
    </div>}
    {selected && <Detail unit={selected} step={shown} path={path}/>}
  </section>;
}

function strategy(path:LevelPath, step:Step) {
  const {core}=path;
  const key=name(core);
  const level=step.level;
  if (level===1) return '첫 보상으로 한 명을 받았다고 가정해요. 아직 구매나 리롤 비용을 잡지 않아요.';
  if (level>path.units.length && !step.waiting.length) return '목표 명단은 이미 완성됐어요. 빈자리는 앞줄이 빨리 무너지면 방어, 전투가 길어지면 공격 역할로 비교해 보세요.';
  if (level<=3) {
    const front=isFront(step.board[0].characterId);
    if (step.board.every(u=>isFront(u.characterId)===front)) {
      const next=path.steps.slice(level).find(s=>s.add.some(u=>isFront(u.characterId)!==front));
      const join=next?.add.find(u=>isFront(u.characterId)!==front);
      return join ? `${next!.level}레벨에 ${name(join.characterId)}를 ${front?'뒷줄':'앞줄'}에 추가해요.`
        : '같은 줄에 모인 명단이에요. 가장 먼저 쓰러지는 기물의 위치를 비교해요.';
    }
    return '앞줄과 뒷줄을 유지해요. 한 번 더 돌리는 대신 자연 상점에서 같은 기물 세 장이 모이는지 봐요.';
  }
  const present=step.board.some(u=>u.characterId===core);
  if (price(core)<=2) return `${key} ${present?'여러 장이 모이면':'조건을 채우고 두 장 이상 보이면'} 이자를 해치지 않는 범위에서 2성을 비교해요. 한 장뿐이면 같은 역할의 2성을 유지해요.`;
  if (price(core)===3) return level<6
    ? `${key} 한 장을 찾으려고 골드를 다 쓰기보다, 앞뒤가 갖춰진 상태에서 한 자리를 더 여는 비용을 모아요.`
    : `${key} 두 장과 구매비가 있다면 2성 완성을 연습해요. 한 장뿐이고 체력이 넉넉하면 다음 레벨 비용을 남겨요.`;
  return level<7 ? `${key} 전에 같은 줄의 저비용 기물로 버텨요. 앞줄이 두 번 연속 일찍 무너지면 레벨보다 앞줄 2성을 먼저 비교해요.`
    : `${key} ${present?'합류 뒤에는 앞줄이 버티는지 먼저 봐요.':'해금과 구매비를 먼저 확인해요.'} 대체 기물이 2성이라면 새 1성 한 장만 보고 팔지 않아요.`;
}

function Detail({unit,step,path}:{unit:DeckUnit;step:Step;path:LevelPath}) {
  const id=unit.characterId;
  const gate=gateFor(id);
  const fallback=step.fallback.get(unit.instanceId);
  const target=path.steps.slice(step.level).find(next=>next.out.some(u=>u.instanceId===unit.instanceId));
  const successor=target?.swaps.find(s=>s.from.instanceId===unit.instanceId)?.to;
  return <div className="level-unit">
    <Portrait entry={champions.get(id)} variant="splash" eager/>
    <div>
      <strong>{name(id)} · {temporary(unit)?'임시':id===path.core?'핵심':'목표'} · {price(id)}골드</strong>
      <p>{isFront(id)?'앞쪽에서 첫 공격을 받아 뒷줄을 지켜요.':'앞줄 뒤에서 안전하게 공격할 시간을 벌어요.'}</p>
      {successor && <p>{target!.level}레벨 예시에서 {name(successor.characterId)} 확보 후 교체를 비교해요.</p>}
      {step.level>1 && fallback && <p>안 나오면 · {name(fallback)}로 같은 줄을 맡겨요.</p>}
      {gate && <p className="level-gold">해금{gate.level && ` · ${gate.level}레벨 이상`} — {gate.hint}</p>}
      {unit.itemIds.map(item=><p key={item}>{items.get(item)!.name} = {recipes.get(item)?.map(id=>items.get(id)!.name).join(' + ')}</p>)}
      {!!memberships(id).length && <small>{memberships(id).join(' · ')}</small>}
    </div>
  </div>;
}

export function LevelGuide({id,preferred,initialLevel=2,initialConditional=false,initialRound='',onClose,onPractice,readOnly=false,inline}:{
  id:string; preferred?:GuideFocus; initialLevel?:number; initialConditional?:boolean; initialRound?:string;
  onClose:()=>void; onPractice?:(lesson:import('../coach').Lesson)=>void; readOnly?:boolean;
  inline?:{onLevel?:(level:number,round:string)=>void; onPopout?:(level:number,round:string)=>void};
}) {
  const [conditional,include]=useState(initialConditional);
  const path=useMemo(()=>levelPath(id,preferred,conditional),[id,preferred,conditional]);
  const plan=useMemo(()=>path && roundPlan(path),[path]);
  const [timed,setTimed]=useState(!!inline);
  const [requested,change]=useState(initialLevel);
  const [round,setRound]=useState(initialRound);
  const [previous,compare]=useState(false);
  const rail=useRef<HTMLDivElement>(null);
  function move(level:number,at=plan!.times[level-1]) {
    change(level);
    compare(false);
    if (timed) setRound(at);
    if (inline) { inline.onLevel?.(level,at);window.scrollTo(0,0); }
    rail.current?.closest('dialog')?.scrollTo(0,0);
  }
  if (!path || !plan) return <Modal title="레벨별 빌드업" onClose={onClose}>이 버전의 명단은 아직 검수 전이에요.</Modal>;
  // A final board can have more units than standard levels (extra team slots).
  const level=Number.isInteger(requested) ? Math.min(path.steps.length,Math.max(1,requested)) : 1;
  const step=path.steps[level-1];
  const {board,add,keep,waiting,transfers}=step;
  const selected=rounds.find(r=>r.id===round);
  const turn=timed ? roundActions(plan,step,selected && plan.levelAt(round)===level ? round : plan.times[level-1]) : undefined;
  const stage=turn?.stage ?? selected;
  const jump=(at:string)=>move(plan.levelAt(at),at);
  const paused=stage && !stage.allowBudget ? stage.kind==='공동 선택'?'공동 선택에서 재료 고르기':
    stage.kind==='조우'?'조우 효과 확인하기':'첫 보상 확인하기' : undefined;
  const next=path.steps.slice(level).find(s=>s.add.length);
  const equipped=board.filter(u=>u.itemIds.length);
  const pending=waiting.filter(u=>gateFor(u.characterId));
  const gated=board.filter(u=>gateFor(u.characterId));
  const disputed=path.units.filter(u=>gateFor(u.characterId)?.disputed);
  const earlyGate=stage?.id.startsWith('1-') && plan.unlock;
  const purchases=turn?.buy ?? step.buy;
  const buyTotal=turn?.transition ? turn.purchaseBudget ?? turn.cost : 0;
  const gates=[...new Set(purchases.map(u=>gateFor(u.characterId)))].filter((g):g is Gate=>!!g && g!==turn?.gate);
  const latePyke=level===7 && pending.some(u=>u.characterId==='DA_Pyke19');
  const rollUnit=turn?.rollTarget && board.find(u=>u.characterId===turn.rollTarget);
  const rollSub=rollUnit && step.fallback.get(rollUnit.instanceId);
  const sample=path.guide?.deck.sampleBoards;
  const specialCost=step.buy.filter(u=>price(u.characterId)>5).reduce((n,u)=>n+price(u.characterId),0);
  const source=library as {scope?:{gameVersion:string;gameType:string}};
  const observation=(path.guide?.deck as {observationPeriod?:{firstPlayedAt:string;lastPlayedAt:string}}|undefined)?.observationPeriod;
  const content=<>
    <div className="level-caption">
      {!inline && !turn && <strong>{path.title}</strong>}
      <span>{turn?<><b>{plan.label}</b> · </>:conditional?'해금 가정 · ':''}연습 예시</span>
      {!inline && <button className="button compact" onClick={()=>{
        setTimed(!timed);compare(false);
        if (!timed) {setRound('2-1');change(plan.levelAt('2-1'));}
        else setRound('');
      }}>{timed?'레벨별로 보기':'라운드별로 보기'}</button>}
      {turn ? <select aria-label="공략 라운드" value={turn.stage.id} onChange={e=>jump(e.target.value)}>
        {rounds.map(r=><option key={r.id} value={r.id}>{r.id} · {r.kind}</option>)}
      </select> : <select aria-label="빌드업 스테이지" value={round} onChange={e=>setRound(e.target.value)}>
        <option value="">스테이지 선택</option>
        {rounds.map(r=><option key={r.id} value={r.id}>{r.id} · {r.kind}</option>)}
      </select>}
    </div>
    <div className="level-rail" ref={rail} role="group" aria-label="연습 레벨" data-timed={timed}>
      {path.steps.map(s=><button key={s.level} aria-label={`${s.level}레벨`} aria-pressed={level===s.level}
        onClick={()=>move(s.level)}>{s.level}{turn && <small>{s.level>plan.last?'선택':plan.times[s.level-1]}</small>}</button>)}
    </div>
    <div className="level-columns">
      <section className="level-actions" aria-label="레벨별 변화">
        <header aria-live="polite">
          <h3>{turn?`${stage!.id} · ${level}레벨`:level===1?'1레벨':`${level-1} → ${level}레벨`}</h3>
          <b>{paused?'구매 보류':turn ? buyTotal ? `1장씩 총 ${buyTotal}골드` :
            turn.rollTarget ? `${name(turn.rollTarget)} 한 장 ${price(turn.rollTarget)}골드` : stage!.kind :
            level===1?'첫 보상 가정':`구매 ${step.cost-specialCost}골드${specialCost?` · 특수 ${specialCost}골드 별도`:''}`}</b>
        </header>
        {turn?.condition && <p className="round-tip">{turn.condition}</p>}
        {turn?.gate && <p className="level-gold">{name(turn.gate.id)} · {turn.gate.id==='DA_Seraphine19_Indie'
          ? `2-4 전에 못 열었다면 리롤 생략${rollSub?` · ${name(rollSub)}로 대체`:''}` : turn.gate.hint}</p>}
        <Checklist key={`${id}:${level}:${conditional}:${turn?.stage.id ?? paused}`} step={step} paused={paused} readOnly={readOnly} turn={turn}/>
        {turn?.tip && <p className="round-tip">{turn.tip}</p>}
        {turn && earlyGate && <p className="level-gold">세라핀 해금 준비 · 2-4 전까지 상점 새로고침 총 4회</p>}
        {turn && !paused && latePyke && <p className="level-gold">파이크 준비 · 전투 종료 시 85골드 이상 남기기</p>}
        {turn?.opening && <p className="build-opening-sub">없으면 · {board.flatMap(u=>{
          const sub=step.fallback.get(u.instanceId);
          return sub ? [`${name(u.characterId)}→${name(sub)}`] : [];
        }).join(' · ')}</p>}
        {turn && !turn.opening && !!purchases.length && <div className="build-sub">
          {purchases.map(u=>{
            const sub=step.fallback.get(u.instanceId);
            return sub && <p key={u.instanceId}>{name(u.characterId)} 없으면 → {name(sub)}{step.out.some(v=>v.characterId===sub)?' 유지':'로 대체'}</p>;
          })}
        </div>}
        {turn && !!gates.length && <details className="build-gates" key={`gates:${turn.stage.id}`}>
          <summary>해금 조건 · {gates.map(g=>name(g.id)).join(' · ')}</summary>
          {gates.map(g=><p key={g.id} className="level-gold">{name(g.id)} · {g.hint}</p>)}
        </details>}
        {inline && !!disputed.length && <p className="level-gold">{names(disputed)} · 해금 자료 불일치로 보류</p>}
        {fieldSlots(path.units)>path.steps.length && <p className="level-gold">최종 {path.units.length}명 · 추가 전장 칸 필요</p>}
        {turn ? <div className="round-nav">
          {turn.previous && <button className="button" aria-label={`이전 · ${turn.previous.id}`} onClick={()=>jump(turn.previous!.id)}>이전</button>}
          <button className="button primary level-next" onClick={()=>turn.next?jump(turn.next.id):onClose()}>
            {turn.next?<>다음 · {turn.next.id} {plan.levelAt(turn.next.id)}레벨<Icon name="arrow" size={17}/></>:inline?'덱 선택으로':'공략 닫기'}
          </button>
        </div> : <button className="button primary level-next" onClick={()=>next?move(next.level):onClose()}>
          {next?<>다음 · {next.level}레벨<Icon name="arrow" size={17}/></>:'공략 닫기'}</button>}
        {!readOnly && turn?.rollTarget && <RoundBudget key={turn.stage.id} turn={turn} level={level}/>}
      </section>
      <Formation step={step} path={path} previous={previous} compare={compare} paused={!!paused || !!turn && !turn.transition}/>
      <div className="level-more">
        {!readOnly && onPractice && <button className="button level-try" onClick={()=>onPractice({id,preferred,level:previous?level-1:level,conditional,round:turn?.stage.id ?? round})}>이 보드로 상황 연습<Icon name="arrow" size={16}/></button>}
        {!paused &&
        <details key={level} className="level-notes">
        <summary>{gated.length+pending.length?'해금 조건 · ':''}장비와 운영 팁</summary>
        {turn ? <p className="level-tip">{plan.slow?'이 명단에서 가장 자주 관측된 성급이 3성인 저비용 기물을 골랐어요.':'주요 기물을 2성으로 맞추는 예시예요.'} 레벨업·리롤 시점과 중단선은 일반 경제를 가정한 연습 규칙이에요. 아래는 레벨별 보드 변화예요.</p> :
          <p className="level-tip"><b>{path.style}</b> · {strategy(path,step)}</p>}
        {level>1 && <p className="level-hint">상점이 열리고 조건을 채웠을 때의 1성 구매 예시예요. 판매금은 빼지 않았어요.</p>}
        {!!step.out.length && <p>임시 기물 판매 +{step.out.reduce((n,u)=>n+price(u.characterId),0)}골드 · 1성 기준</p>}
        {add.map(u=><p key={u.instanceId}><b>{name(u.characterId)}</b> · {step.back.includes(u)?'대기석 복귀 · 0골드':
          `${temporary(u)?'임시':'목표'} · ${price(u.characterId)}골드`}</p>)}
        {level>1 && !!keep.length && <p><b>유지</b> {names(keep)}</p>}
        <p><b>대기석 {step.reserve.length}장</b> {names(step.reserve)}</p>
        {step.swaps.map(({from,to})=><p key={from.instanceId}><b>{name(to.characterId)} 미등장</b> · {name(from.characterId)} 유지</p>)}
        {transfers.map(({from,to,item})=><p className="level-move" key={from.instanceId}>
          <Portrait entry={items.get(item)} eager/><span>{items.get(item)!.name}<br/>{name(from.characterId)} 판매 후 → {name(to.characterId)}</span>
        </p>)}
        {next && <p><b>다음 변화</b> {next.level}레벨 · {names(next.add)}</p>}
        {gated.length+pending.length>0 && <div>
          <h4>해금 가정과 남은 조건 · {gated.length+pending.length}명</h4>
          {[...gated,...pending].map(u=>{
            const gate=gateFor(u.characterId)!;
            return <p key={u.instanceId}><b>{name(u.characterId)}</b> {gate.level?`${gate.level}레벨 이상 · `:''}
              {gate.disputed?'자료 불일치 · ':gated.includes(u)?'달성 가정 · ':''}{gate.hint}</p>;
          })}
        </div>}
        {!!disputed.length && <div>
          <p className="level-gold">{names(disputed)} · 해금 자료가 달라 {conditional?'획득 가능하다고 가정했어요.':'임시 기물로 남겨 뒀어요.'}</p>
          {!inline && <button className="button compact" aria-pressed={conditional} onClick={()=>{include(!conditional);move(level);}}>
            {conditional?'임시 기물로 돌아가기':'획득 가능한 경우 비교'}</button>}
        </div>}
        {!!equipped.length && <details><summary>장비와 재료 · {equipped.length}명</summary>
          {equipped.map(u=>{
            const item=u.itemIds[0];
            return <p className="level-move" key={u.instanceId}><Portrait entry={items.get(item)} eager/>
              <span><b>{name(u.characterId)}</b> {items.get(item)!.name}<br/>{recipes.get(item)?.map(part=>items.get(part)!.name).join(' + ')}</span></p>;
          })}
        </details>}
        <details><summary>특성 변화와 근거</summary>
          <p>{step.groups.map(g=>`${g.label} ${g.count}명`).join(' · ') || '공통 특성 없음'}</p>
          {!!step.changed.length && <p>이전 대비 · {step.changed.map(g=>`${g.label} ${g.from}→${g.to}`).join(' · ')}</p>}
          <p>같은 이름은 한 번만 센 소속 인원이에요. 실제 특성 발동 단계와 다를 수 있어요.</p>
          <p>세트 19 · 정적 자료 {library.catalog.bundleVersion} · {sample?`한국 랭크 최종 보드 ${sample}회와 개별 장비 관측`:'입문용 예제'}.
            레벨·배치·이전 순서는 규칙으로 만든 연습 예시예요. 실제 구매 기록이나 전문가 검수 공략이 아니에요.</p>
          {!!sample && <p>경기 빌드 {source.scope?.gameVersion ?? '미확인'} · 관측 기간 {observation?
            `${observation.firstPlayedAt.slice(0,10)} ~ ${observation.lastPlayedAt.slice(0,10)}`:'미확인'} · 서버 적재 기준 {library.asOf.slice(0,10)} (UTC)</p>}
        </details>
        </details>}
      </div>
    </div>
  </>;
  if (inline) return <main className="beginner level-guide build-home">
    <header className="build-head">
      <h1>{path.title}</h1>
      <button className="button compact" onClick={onClose}>덱 다시 고르기</button>
      {inline.onPopout && <button className="button compact" onClick={()=>inline.onPopout!(previous?level-1:level,previous?plan.times[level-2]:turn!.stage.id)}>
        <Icon name="external" size={16}/>작은 창으로 보기</button>}
    </header>
    {content}
  </main>;
  return <Modal className="level-guide" title="레벨별 빌드업" onClose={onClose}>{content}</Modal>;
}
