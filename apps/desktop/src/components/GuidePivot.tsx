import { useEffect, useMemo, useState, useRef } from 'react';
import { champions, guideTitle, items, lineupChange, name, partIds, recipes, type Guide, type GuideFocus } from '../guide-index';
import { observedPairs, pivotOptions, starterPairs, type Pair } from '../pivot';
import { readAccess } from '../practice-access';
import { Portrait } from './Portrait';
import { Icon } from './Icon';
import { PickSearch } from './PickSearch';
import './guide-pivot.css';
import './recommendation.css';

export { pivotOptions };

function formatNames(ids: string[]) {
  const counts = new Map<string, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts.entries()].map(([id, n]) => n > 1 ? `${name(id)} ×${n}` : name(id)).join(', ');
}

function difference(first:Guide, other:Guide) {
  const {out,add,swap}=lineupChange(first,other);
  if (Math.max(out.length,add.length)>2) return '';
  if (swap) return `${name(out[0])} → ${name(add[0])}`;
  return [out.length && `${formatNames(out)} 제외`, add.length && `${formatNames(add)} 추가`].filter(Boolean).join(' · ');
}

export type PivotDraft = {keep:string[]; part:string; result:string; owned:string[]};
export type PivotCompare = (id:string,focus?:GuideFocus,draft?:PivotDraft)=>void;

function PairShortcuts({onPick}:{onPick:(pair:Pair)=>void}) {
  const [pairs] = useState(starterPairs);
  if (!pairs.length) return <p>기물이나 아이템을 골라 보세요.</p>;
  return <div className="pivot-starters">
    <div className="pivot-label"><h2>자주 쓰인 조합</h2><span>조합을 누르면 추천 덱이 보여요</span></div>
    {pairs.map(pair=>
      <button key={pair.champion} onClick={()=>onPick(pair)}>
        <Portrait entry={champions.get(pair.champion)} variant="splash" eager hideFallback/>
        <strong>{name(pair.champion)}</strong>
        <small>착용 {pair.count}회</small>
        <span className="pair-gear"><Portrait entry={items.get(pair.item)} eager/>{items.get(pair.item)!.name}</span>
        <span className="pair-action">추천 덱 보기<Icon name="arrow" size={16}/></span>
      </button>)}
  </div>;
}

const partLabels: Record<string, string> = {
  DA_Component_BFSword:'대검', DA_Component_RecurveBow:'곡궁', DA_Component_NeedlesslyLargeRod:'지팡이',
  DA_Component_TearOfTheGoddess:'눈물', DA_Component_ChainVest:'조끼', DA_Component_NegatronCloak:'망토',
  DA_Component_GiantsBelt:'허리띠', DA_Component_SparringGloves:'장갑',
};

type Props = {current:string; roster:string[]; compare:PivotCompare;
  draft?:PivotDraft; onConditions?:(draft:PivotDraft)=>void; returnResult?:string};
export function GuidePivot({current,roster,compare,draft,onConditions,returnResult}:Props) {
  const [open,toggle]=useState(!current || !!draft);
  const [access,setAccess]=useState<'checking'|'ready'|'blocked'>('checking');
  const [selection,setSelection]=useState({roster,keep:draft?.keep ?? roster});
  const select=(keep:string[])=>setSelection({roster,keep});
  if (selection.roster.join(',')!==roster.join(',')) {
    const next=[...selection.keep];
    const counts=(ids:string[])=>ids.reduce((map,id)=>map.set(id,(map.get(id) ?? 0)+1),new Map<string,number>());
    const before=counts(selection.roster), now=counts(roster);
    for (const [id,was] of before) {
      const removed=Math.max(0,was-(now.get(id) ?? 0));
      // Copies the user had already left out absorb the loss first.
      const unkept=Math.max(0,was-next.filter(x=>x===id).length);
      for (let i=removed-unkept; i>0; i--) next.splice(next.lastIndexOf(id),1);
    }
    for (const [id,is] of now) {
      // A hand-picked extra may also be the next unit joining the board.
      for (let i=is-(before.get(id) ?? 0); i>0; i--) {
        if (next.filter(x=>x===id).length<is) next.push(id);
      }
    }
    select(next);
  }
  const {keep}=selection;
  const [part,setPart]=useState(draft?.part ?? '');
  const [result,setResult]=useState(draft?.result ?? '');
  const [query,search]=useState('');
  const [owned,setOwned]=useState<string[]>(draft?.owned ?? []);
  const [itemQuery,searchItem]=useState('');
  const [editing,setEditing]=useState(false);
  const panel=useRef<HTMLDetailsElement>(null);
  const controls=useRef<HTMLElement>(null);
  const returnButton=useRef<HTMLButtonElement>(null);
  useEffect(()=>{onConditions?.({keep,owned,part,result});},[onConditions,keep,owned,part,result]);

  useEffect(()=>{
    if (!open) return;
    let alive=true, pending=false;
    async function check(){
      if (pending) return;
      pending=true;
      const state=await readAccess();
      if (alive) setAccess(state==='ready'?'ready':'blocked');
      pending=false;
    }
    void check();
    const timer=setInterval(check,5000);
    window.addEventListener('focus',check);
    return ()=>{alive=false; clearInterval(timer); window.removeEventListener('focus',check)};
  },[open]);

  const ready=open && access==='ready';
  // A result cannot receive focus until the access check has finished.
  useEffect(()=>{
    if (!ready || !returnButton.current) return;
    returnButton.current.focus({preventScroll:true});
    returnButton.current.scrollIntoView({block:'center'});
  },[ready]);
  const options=useMemo(()=>ready ? pivotOptions(current,keep,part,result,owned) : [],[ready,current,keep,part,result,owned]);
  const extras=keep.filter(id=>!roster.includes(id));
  const recipe=recipes.get(result);
  const reset=()=>{setPart('');setResult('')};
  const empty=!keep.length && !owned.length && !part;
  const champion=keep.length===1 && !owned.length && !part ? keep[0] : '';
  const item=!keep.length && !part && owned.length===1 ? owned[0] : '';
  const related=!current && !query && !itemQuery ? observedPairs(champion,item) : [];
  function finishPicking() {
    setEditing(false);
    search('');
    searchItem('');
    if (current) return;
    // When a shortcut or a mobile search disappears, keep keyboard focus in the controls.
    requestAnimationFrame(()=>{
      const root = controls.current;
      if (!root || document.activeElement!==document.body) return;
      const selected = root.querySelector<HTMLButtonElement>('.pivot-selection .pivot-members button');
      (selected ?? root.querySelector('input'))?.focus({preventScroll:true});
    });
  }
  function addChampion(id:string) { select([...keep,id]); finishPicking(); }
  function addItem(id:string) { setOwned([...owned,id]); finishPicking(); }
  function clearAll() {
    select([]);setOwned([]);reset();finishPicking();
  }
  const chosen = [...keep,...owned];
  const quick = !current && empty;
  // Leave the complementary search visible on narrow screens until both choices are made.
  const offer = editing || empty ? 'all' : champion ? 'item' : item ? 'champion' : part && !result ? 'parts' : 'none';
  const content=<>
    {open && !ready && <p role="status">{access==='checking'?'게임 실행 확인 중…':'게임이 종료된 것을 확인한 뒤 비교할 수 있어요.'}</p>}
    {ready && <div className="pivot-grid" data-empty={empty}>
      <section className="pivot-controls" aria-label="추천 조건" data-offer={offer} ref={controls}>
        {current ? <>
          <div className="pivot-label"><strong>남길 기물 {keep.length}명</strong>
            {(keep.length>0 || roster.length>0) && <button onClick={()=>select(keep.length?[]:roster)}>{keep.length?'모두 빼기':'배치 불러오기'}</button>}
          </div>
          <div className="pivot-members">
            {[...roster,...extras].map((id,i,list)=>{
              const count=keep.filter(v=>v===id).length;
              const active=list.slice(0,i).filter(v=>v===id).length<count;
              return <button key={id+i} aria-pressed={active} onClick={()=>{
                if (active) select(keep.filter((_,j)=>j!==keep.lastIndexOf(id)));
                else select([...keep,id]);
              }}><Portrait entry={champions.get(id)} eager/>{name(id)}{active && <Icon name="check" size={14}/>}</button>
            })}
          </div>
        </> : !empty && <div className="pivot-selection">
          <div className="pivot-label"><strong>선택한 조건</strong>
            <button className="pivot-edit" aria-expanded={editing} onClick={()=>editing ? finishPicking() : setEditing(true)}>
              <Icon name={editing?'chevron':'plus'} size={16}/>{editing?'조건 접기':'조건 추가'}
            </button>
            <button onClick={clearAll}><Icon name="refresh" size={14}/>{owned.length || part ? '전체 초기화' : '모두 빼기'}</button>
          </div>
          <div className="pivot-members">
            {chosen.map(id=>{
              const unit=champions.has(id);
              const label=unit ? name(id) : items.get(id)!.name;
              return <button key={id} aria-pressed="true" aria-label={label+' 빼기'} onClick={()=>
                unit ? select(keep.filter(x=>x!==id)) : setOwned(owned.filter(x=>x!==id))}>
                <Portrait entry={unit ? champions.get(id) : items.get(id)} eager/>{label}<Icon name="close" size={15}/>
              </button>
            })}
            {part && <button className="picked-recipe" aria-pressed="true" aria-label="재료 지우기"
              aria-description={items.get(result || part)?.name} onClick={reset}>
              {(recipe ?? [part]).map((id,i)=><span key={i}>
                {i===1 && <Icon name="plus" size={13}/>}<Portrait entry={items.get(id)} eager/>{partLabels[id]}
              </span>)}
              {result && !owned.includes(result) && <span><Icon name="arrow" size={14}/>{items.get(result)?.name}</span>}
              <Icon name="close" size={15}/>
            </button>}
          </div>
        </div>}
        <PickSearch kind="champion" query={query} onSearch={search} onAdd={addChampion}
          excluded={[...roster,...keep]} quick={quick} compact={!!current}/>
        {!current && <PickSearch kind="item" query={itemQuery} onSearch={searchItem} onAdd={addItem}
          excluded={owned} quick={quick}/>}
        {related.length>0 && <div className="pivot-related">
          <strong>{champion ? name(champion)+' 착용 기록' : items.get(item)!.name+' 착용 기물'}</strong>
          <div>{related.map(pair=>
            <button key={pair.champion+pair.item} onClick={()=>champion ? addItem(pair.item) : addChampion(pair.champion)}>
              <Portrait entry={champion ? items.get(pair.item) : champions.get(pair.champion)}/>
              <span>{champion ? items.get(pair.item)!.name : name(pair.champion)}</span> <small>{pair.count}회</small>
            </button>)}</div>
        </div>}
        <div className="pivot-materials">
          <div className="pivot-label">
            <strong>{part && !result ? items.get(part)!.name+' + 재료 선택' : '재료로 찾기'}</strong>
            {part && current ? <button onClick={reset}>재료 지우기</button> :
              result ? <button onClick={()=>setResult('')}><Icon name="undo" size={15}/>두 번째 재료 변경</button> :
              !part && <span>최대 2개</span>}
          </div>
          <div className="pivot-parts">{partIds.map(id=>{
            const extra = items.get(id)!;
            const pair = part && !result && [...recipes].find(([, [a,b]])=>(a===part && b===id)||(a===id && b===part));
            const output = pair && items.get(pair[0]);
            return <button key={id} aria-label={extra.name} title={extra.name + (output ? ' → '+output.name : '')}
              aria-pressed={part===id||!!recipe?.includes(id)} onClick={()=>{
                if (!part || result) {setPart(id);setResult('');finishPicking();return;}
                if (pair) {setResult(pair[0]);finishPicking();}
              }}><Portrait entry={extra} eager/>{!current && <span>{partLabels[id]}</span>}
              {!current && output && <small>{output.name}</small>}
            </button>
          })}</div>
        {recipe && <div className="pivot-formula">
          {recipe.map((id,i)=><span key={i}>{i===1 && '+ '}<Portrait entry={items.get(id)}/>{items.get(id)?.name}</span>)}
          <span>→ <Portrait entry={items.get(result)}/>{items.get(result)?.name}</span>
        </div>}
        </div>
      </section>
      <section className="pivot-results">
        {!current && empty ?
          <PairShortcuts onPick={pair=>{
            select([pair.champion]);setOwned([pair.item]);finishPicking();
          }}/> : <>
          <div className="pivot-label"><strong aria-live="polite">{options.length ? `추천 덱 ${options.length}개` : empty ? '기물이나 아이템을 골라 보세요.' : '조건에 맞는 덱이 없어요.'}</strong>
            {!current && options.length>0 && <span>일치하는 조건이 많은 순</span>}</div>
          {!options.length && !empty && <div className="pivot-members pivot-retry">
            {!!keep.length && !!(owned.length || part) && !!pivotOptions(current,keep,'','').length &&
              <button onClick={()=>{setOwned([]);reset();finishPicking()}}>기물만으로 찾기</button>}
            {!!owned.length && !!(keep.length || part) && !!pivotOptions(current,[],'','',owned).length &&
              <button onClick={()=>{select([]);reset();finishPicking()}}>완성 아이템만으로 찾기</button>}
            {!!part && !!(owned.length || keep.length) && !!pivotOptions(current,[],part,result).length &&
              <button onClick={()=>{select([]);setOwned([]);finishPicking()}}>재료만으로 찾기</button>}
          </div>}
        </>}
        {options.map(({guide,matchedIds,missingIds,focus,out,equipment,badges},index)=>{
          const change=!current && index>0 ? difference(options[0].guide.deck,guide.deck) : '';
          const highlighted=[...matchedIds];
          const summary = [
            keep.length>0 && `${matchedIds.length}/${keep.length}명 유지`,
            owned.length>0 && `장비 ${equipment.length}/${owned.length}개`,
            `관측 ${guide.deck.sampleBoards}회`,
          ].filter(Boolean).join(' · ');
          return <button key={guide.deck.id} ref={returnResult===guide.deck.id ? returnButton : undefined} onClick={()=>{
            compare(guide.deck.id,focus ?? {champion:matchedIds[0]},{keep,part,result,owned});
          }}>
            <strong>{guideTitle(guide)}{!current && <small>{guide.steps.length}명</small>}<b>{summary}</b></strong>
            {!current && <span className="pivot-open">공략 보기<Icon name="arrow" size={16}/></span>}
            {!current && <span className="pivot-lineup" aria-hidden="true">{guide.steps.map(u=>{
              const slot=highlighted.indexOf(u.characterId);
              if (slot>=0) highlighted.splice(slot,1);
              return <span key={u.instanceId} title={name(u.characterId)} data-kept={slot>=0}>
                <Portrait entry={champions.get(u.characterId)}/>
                <span>{name(u.characterId)}</span>
              </span>;
            })}</span>}
            {badges.map(e=><span key={`${e.item}:${e.champion}`} className="pivot-item">
              <Portrait entry={items.get(e.item)}/>{items.get(e.item)?.name} → {name(e.champion)}
              {!!matchedIds.length && !matchedIds.includes(e.champion) && <small>다른 기물 착용</small>}
            </span>)}
            {!!matchedIds.length && <span className="pivot-keep">유지 · {formatNames(matchedIds)}</span>}
            {!!out.length && <span>교체 · {formatNames(out)}</span>}
            {change && <span className="pivot-change">첫 덱과 차이 · {change}</span>}
            {!!missingIds.length && <span className={change && keep.length<=1 ? 'sr-only' : 'pivot-add'}>추가 · {formatNames(missingIds)}</span>}
            {current && <Icon name="arrow" size={16}/>}
          </button>;
        })}
      </section>
    </div>}
  </>;
  if (!current) return <section className="pivot" data-pick="recommend" tabIndex={-1} aria-label="경기 전 덱 추천">{content}</section>;
  return <details className="pivot" ref={panel} open={open} onToggle={event=>{
    const isOpen=event.currentTarget.open;
    if (isOpen && !open) setAccess('checking');
    toggle(isOpen);
  }} onKeyDown={e=>{
    if(e.key==='Escape' && open && panel.current){
      panel.current.open=false;
      panel.current.querySelector('summary')?.focus();
    }
  }}>
    <summary><Icon name="search" size={17}/>다른 덱 찾기 <span>경기 전 연습</span><Icon name="chevron" size={16}/></summary>
    {content}
  </details>
}
