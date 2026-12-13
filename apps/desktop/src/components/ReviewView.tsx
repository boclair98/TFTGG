import { useEffect, useMemo, useState } from 'react';
import type { ReviewResult } from '../types';
import type { Piece } from '../../electron/ow-input.mjs';
import { champions, items, nameOf, deckCount, set, collected, compareInventory, leads, scenes, type Match } from '../review';
import { examplePlacement } from '../example-placement';
import { Board } from './Board';
import { Portrait } from './Portrait';
import './beginner-guide.css';
import './review.css';

const statusText = {
  unavailable:'Overwolf 미연결', waiting:'경기 대기 중', locked:'경기 중 복기 잠김',
  empty:'종료 기록 없음', error:'Overwolf 수신 오류', ready:'종료 기록 도착',
};
function useResult() {
  const [value, update] = useState<ReviewResult>({status:'unavailable'});
  useEffect(() => {
    const get = window.tftgg?.getReview;
    if (!get) return;
    let closed = false, timer = 0;
    async function poll() {
      const result = await get!().catch(() => ({ status:'error' as const }));
      if (closed) return;
      update(result);
      timer = window.setTimeout(poll, 1800);
    }
    void poll();
    return () => { closed = true; window.clearTimeout(timer); };
  }, []);
  return value;
}
function Item({id}:{id:string}) {
  return <span className="rv-item"><Portrait entry={items.get(id)} eager />{nameOf(id)}</span>;
}
function Pieces({units}:{units:Piece[] | null}) {
  if (!units?.length) return <span>{units ? '없음' : '미확인'}</span>;
  return <div className="rv-units">{units.map((piece,i) => <span key={i}>
    <Portrait entry={champions.get(piece.id)} eager />
    <span>{nameOf(piece.id)}{piece.stars > 1 && <b> {piece.stars}★</b>}</span>
  </span>)}</div>;
}
function title(m:Match, list:Match[]) {
  const pair = leads(m);
  const similar = list.filter(other => other !== m && leads(other).every(id => pair.includes(id)));
  const extra = similar.length && m.composition.unitIds.find(id => !pair.includes(id)
    && similar.some(other => !other.composition.unitIds.includes(id)));
  return [...pair, ...(extra ? [extra] : [])].map(nameOf).join(' · ');
}
function Example({match, recipes, pause, list}:{list:Match[]; match:Match; recipes:Map<string,readonly string[]>; pause:()=>void}) {
  const deck = match.composition;
  const recipe = deck.equipment.find(e => recipes.has(e.item));
  const [focus, select] = useState(recipe?.champion ?? leads(match)[0]);
  const units = examplePlacement(deck.unitIds.map((characterId,i) =>
    ({instanceId:String(i), characterId, cell:null, itemIds:[], starLevel:1})));
  const gear = deck.equipment.filter(e => e.champion === focus && !e.item.startsWith('DA_Component_')).slice(0,3);
  return <section className="rv-panel rv-target">
    <div className="rv-heading"><h2>{title(match, list)}</h2><span>배치 예시 · {deck.sampleBoards}회 관측</span></div>
    <p className="rv-diff">{match.missingIds.length
      ? '더 필요한 기물  ·  ' + match.missingIds.map(nameOf).join(', ') : '모든 기물이 일치해요.'}</p>
    <Board units={units} champions={champions} items={items} readonly beginner
      selectedId={units.find(u => u.characterId === focus)?.instanceId}
      onCell={cell => {const unit = units.find(u => u.cell === cell); if (unit) {pause(); select(unit.characterId);} }} />
    <div className="rv-gear"><Portrait entry={champions.get(focus)} variant="splash" eager />
      <div><strong>{nameOf(focus)}</strong> · 이 조합에서 착용한 장비
        <div className="rv-wrap">{gear.length ? gear.map(e => <Item key={e.item} id={e.item}/>) : '관측한 장비가 없어요.'}</div>
      </div>
    </div>
    {recipe && <div className="rv-recipe"><strong>{nameOf(recipe.champion)} 장비 조합법</strong>
      <div className="rv-wrap"><Item id={recipes.get(recipe.item)![0]}/> + <Item id={recipes.get(recipe.item)![1]}/> → <Item id={recipe.item}/></div>
    </div>}
  </section>;
}

export function ReviewView() {
  const result = useResult();
  const [source, change] = useState<'sample'|'record'>('sample');
  const [index, step] = useState(0);
  const [playing, play] = useState(false);
  const [choice, choose] = useState(0);
  const demo = source === 'sample';
  const input = demo ? scenes[index].data : result.status === 'ready' ? result.snapshot : null;
  const analysis = useMemo(() => input && compareInventory(input), [input]);
  const candidates = analysis?.candidates.slice(0,3) ?? [];
  const selected = candidates[choice] ?? candidates[0];
  function seek(i:number) { step(i); choose(0); }
  useEffect(() => {
    if (!playing) return;
    if (index === scenes.length-1) { play(false); return; }
    const timer = window.setTimeout(() => seek(index+1), 5500);
    return () => window.clearTimeout(timer);
  }, [playing,index]);
  return <main className="beginner review">
    <div className="rv-heading">
      <h1>{demo ? '모의 경기로 덱 찾기' : '지난 경기 복기'}</h1>
      <span>{statusText[result.status]}</span>
      {(result.status === 'ready' || !demo) && <button className="button" onClick={() => {
        play(false); choose(0); change(demo ? 'record' : 'sample');
      }}>{demo ? '지난 경기 보기' : '모의 경기 보기'}</button>}
    </div>
    {demo && <div className="rv-controls">
      <span>연습용 예시 · 실제 게임과 무관해요</span>
      <div>{scenes.map((s,i) => <button key={s.label} aria-pressed={index === i} onClick={() => {play(false); seek(i);}}>{s.label}</button>)}</div>
      <button className="button primary" onClick={() => {
        if (index === scenes.length - 1) seek(0);
        play(!playing);
      }}>{playing ? '일시정지' : index === 0 ? '예시 재생' : index === scenes.length-1 ? '다시 재생' : '이어 재생'}</button>
    </div>}
    {input && analysis ? <div className="rv-layout">
      <div className="rv-column">
        <section className="rv-panel">
          <div className="rv-heading"><h2>{demo ? scenes[index].label + ' 기물과 아이템' : '마지막으로 확인한 기물과 아이템'}</h2><span>세트 {set}</span></div>
          <div className="rv-row"><b>전장</b><Pieces units={input.board}/></div>
          <div className="rv-row"><b>대기석</b><Pieces units={input.bench}/></div>
          <div className="rv-row"><b>보관함</b><div className="rv-wrap">{input.loose?.length
            ? input.loose.map((id,i) => <Item key={i} id={id}/>) : input.loose ? '없음' : '미확인'}</div></div>
          {[...input.board, ...input.bench ?? []].filter(u => u.items.length).map((u,i) =>
            <div key={i} className="rv-row"><b>{nameOf(u.id)}</b><div className="rv-wrap">{u.items.map((id,j) => <Item key={j} id={id}/>)}</div></div>)}
          {!!analysis.unknown && <p role="status">세트 자료에 없는 기물이나 아이템 {analysis.unknown}개를 제외했어요.</p>}
        </section>
        <section className="rv-panel" aria-label="비슷한 덱">
          <div className="rv-heading"><h2>비슷한 덱</h2><span>수집한 {deckCount}개 비교</span></div>
          {!selected && <p role="status">겹치는 기물이나 장비가 없어요.</p>}
          {candidates.map((m,i) => <button className="rv-choice" aria-pressed={m === selected} key={m.composition.id}
            onClick={() => { play(false); choose(i); }}>
            {leads(m).map(id => <Portrait entry={champions.get(id)} key={id} eager/>)}
            <span><strong>{title(m,candidates)}</strong><small>기물 {m.matchedIds.length}/{m.composition.unitIds.length} 일치
              {m.matchingItemIds.length > 0 && ' · 장비 ' + m.matchingItemIds.length + '종 일치'}
              {m.craftableItemIds.length > 0 && ' · 제작 가능'}</small></span>
            {selected === m && <b>선택</b>}
          </button>)}
        </section>
      </div>
      {selected && <Example key={source + index + selected.composition.id} match={selected} list={candidates} recipes={analysis.recipes} pause={() => play(false)}/>}
    </div> : <p role="status">지금은 복기할 수 없어요. {statusText[result.status]}</p>}
    <p className="rv-foot">한국 서버 · {collected} 수집 · 겹치는 기물 수, 장비 종류, 제작 가능 여부 순으로 비교해요. 실제 승률이나 최적 배치를 뜻하지 않아요.</p>
  </main>;
}
