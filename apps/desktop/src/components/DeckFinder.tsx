import { useMemo, useState } from 'react';
import { champions, guideTitle, matchesTerm, name, normalize } from '../guide-index';
import { learned, observedBoards, partners, recommendedDecks } from '../roster-recommendations';
import { levelPath } from '../level-path';
import { roundPlan } from '../round-plan';
import { gateFor } from '../set19-guide';
import { Icon } from './Icon';
import { Portrait } from './Portrait';
import './deck-finder.css';

export function DeckFinder({active,onPick}:{active:boolean;onPick:(id:string,level:number,round:string)=>void}) {
  const [query,search]=useState('');
  const [core,setCore]=useState<string[]>([]);
  const [count,show]=useState(3);
  const suggestions=useMemo(()=>active?partners(core):[],[active,core]);
  const results=useMemo(()=>active?recommendedDecks(core,query):[],[active,core,query]);
  const cards=useMemo(()=>results.slice(0,count).map(result=>{
    const plan=roundPlan(levelPath(result.guide.deck.id)!);
    return {...result,label:plan.label,level:plan.levelAt('2-1')};
  }),[results,count]);
  if (!active) return null;
  const options=query.trim() ? [...champions.keys()].filter(id=>!core.includes(id) &&
    matchesTerm(name(id),normalize(query))).slice(0,6) : [];
  function change(ids:string[]) { setCore(ids);search('');show(3); }
  function pick(id:string) { change([...core,id]); }
  return <section className="deck-finder" aria-label="AI 덱 추천">
    <header><h1>AI 덱 추천</h1>
      <label className="search-input">
        <Icon name="search" size={18}/>
        <input aria-label="추천 덱 검색" placeholder="덱, 챔피언, 특성 검색" type="search" autoComplete="off" maxLength={100} value={query}
          onChange={e=>{search(e.target.value);show(3);}}/>
      </label>
    </header>
    {!!core.length && <div className="finder-chips"><b>내 기물</b>{core.map(id=>
      <button key={id} onClick={()=>change(core.filter(c=>c!==id))} aria-label={`${name(id)} 선택 해제`}>
        <Portrait entry={champions.get(id)}/>{name(id)}<Icon name="close" size={14}/>
      </button>)}</div>}
    {core.length<9 && !!options.length && <div className="finder-chips"><b>포함할 기물</b>{options.map(id=>
      <button key={id} onClick={()=>pick(id)} aria-label={`${name(id)} 포함`}>
        <Portrait entry={champions.get(id)}/>{name(id)}<Icon name="plus" size={14}/>
      </button>)}</div>}
    {core.length<9 && !query && !!suggestions.length && <div className="finder-chips" aria-label="함께 쓸 기물">
      <b>함께 쓸 기물</b>{suggestions.map(id=>
        <button key={id} onClick={()=>pick(id)} aria-label={`${name(id)} 포함`}>
          <Portrait entry={champions.get(id)}/>{name(id)}{gateFor(id) && ' · 해금'}<Icon name="plus" size={14}/>
        </button>)}
    </div>}
    <div className="finder-decks" aria-live="polite">
      {cards.map(({guide,standard,label,level})=>
        <button key={guide.deck.id} onClick={()=>onPick(guide.deck.id,level,'2-1')} data-build={guide.deck.id}>
          <span className="finder-name"><strong>{guideTitle(guide)}</strong>
            <span className="finder-timing">{label}</span>
            <small>{guide.steps.length}명 · {standard?`4위 이내 ${guide.topFour}회`:`관측 ${guide.deck.sampleBoards}회`}
              {guide.gates.some(g=>g.disputed)?' · 해금 보류':!!guide.gates.length && ` · 해금 ${guide.gates.length}명`}</small>
          </span>
          <span className="finder-lineup">{guide.steps.map(u=>
            <span key={u.instanceId} data-kept={core.includes(u.characterId)} title={name(u.characterId)}>
              <Portrait entry={champions.get(u.characterId)} eager/>
              <span className="sr-only">{name(u.characterId)} </span>
            </span>)}</span>
          <span className="finder-open">라운드 공략<Icon name="arrow" size={16}/></span>
        </button>)}
      {!results.length && <p>모두 포함한 기록이 없어요. 검색어나 기물을 줄여 보세요.</p>}
    </div>
    {results.length>count && <button className="button compact" onClick={()=>show(count+6)}>덱 더 보기 · {results.length-count}개</button>}
    <details><summary>학습 근거 · 유럽 세트 4 / 한국 세트 19</summary>
      <p>유럽에서 앞선 패치 50판 이상, 평균 4위 이내였던 {learned.players}명을 선별했어요. 이 중 상위 4위 최종 보드 {learned.trainingBoards.toLocaleString('ko-KR')}개로 기물 조합을 학습했어요.</p>
      <p>한국 랭크 4위 이내 최종 보드 {observedBoards}개에서 함께 나온 기물을 바탕으로 덱을 골라요. 검색하면 다른 순위의 덱도 볼 수 있어요. 라운드별 레벨업·리롤과 배치는 규칙으로 만든 연습 예시예요.</p>
    </details>
  </section>;
}
