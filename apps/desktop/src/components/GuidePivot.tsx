import { useEffect, useState, useRef } from 'react';
import { champions, guides, guideTitle, items, name, normalize, partIds, recipes, type GuideFocus } from '../guide-index';
import { rosterMatches, compareCandidates } from '../roster';
import { readAccess } from '../practice-access';
import { Portrait } from './Portrait';
import { Icon } from './Icon';
import './guide-pivot.css';

// Each selected copy can be retained once. A recipe is a filter, not an assumed inventory.
export function pivotOptions(current:string, keep:string[], part:string, result:string) {
  const counts = new Map<string,number>();
  for (const id of keep) counts.set(id,(counts.get(id) ?? 0)+1);
  if (!keep.length && !part) return [];
  return guides.flatMap(guide=>{
    if (guide.deck.id===current) return [];
    const match=rosterMatches(guide.deck,counts);
    if (keep.length && !match.matchedIds.length) return [];
    const gear = guide.gear.filter(e=>part && recipes.get(e.item)?.includes(part) && (!result || e.item===result));
    if (part && !gear.length) return [];
    const focus = gear.find(e=>match.matchedIds.includes(e.champion)) ?? gear[0];
    const out=[...keep];
    for (const id of match.matchedIds) out.splice(out.indexOf(id),1);
    return [{...match,guide,focus,out}];
  }).sort(compareCandidates).slice(0,3);
}

type Props = {current:string; roster:string[]; compare:(id:string,focus?:GuideFocus)=>void};
export function GuidePivot({current,roster,compare}:Props) {
  const [open,toggle]=useState(false);
  const [access,setAccess]=useState<'checking'|'ready'|'blocked'>('checking');
  const [keep,select]=useState<string[]>([]);
  const [part,setPart]=useState('');
  const [result,setResult]=useState('');
  const [query,search]=useState('');
  const panel=useRef<HTMLDetailsElement>(null);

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
  const options=ready ? pivotOptions(current,keep,part,result) : [];
  const other=normalize(query) ? [...champions.keys()].filter(id=>normalize(name(id)).includes(normalize(query)) && !roster.includes(id) && !keep.includes(id)).slice(0,8) : [];
  const extras=keep.filter(id=>!roster.includes(id));
  const recipe=[...recipes].find(([id])=>id===result);
  const reset=()=>{setPart('');setResult('')};
  return <details className="pivot" ref={panel} onToggle={event=>{
    const isOpen=event.currentTarget.open;
    if (isOpen && !open) {select(roster);reset();search('');setAccess('checking')}
    toggle(isOpen);
  }} onKeyDown={e=>{
    if(e.key==='Escape' && open && panel.current){
      panel.current.open=false;
      panel.current.querySelector('summary')?.focus();
    }
  }}>
    <summary><Icon name="search" size={17}/>다른 덱 찾기 <span>경기 전 연습</span><Icon name="chevron" size={16}/></summary>
    {open && !ready && <p role="status">{access==='checking'?'게임 실행 확인 중…':'게임이 종료된 것을 확인한 뒤 비교할 수 있어요.'}</p>}
    {ready && <div className="pivot-grid">
      <section>
        <div className="pivot-label"><strong>남길 기물 {keep.length}명</strong>
          <button onClick={()=>select(keep.length?[]:roster)}>{keep.length?'모두 빼기':'배치 불러오기'}</button></div>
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
        <input type="search" placeholder="다른 기물 추가" aria-label="다른 기물 추가" value={query} onChange={e=>search(e.target.value)}/>
        {normalize(query) && <div className="pivot-members">{other.length?other.map(id=>
          <button key={id} onClick={()=>{select([...keep,id]);search('')}}><Portrait entry={champions.get(id)}/>{name(id)} +</button>):'추가할 기물이 없어요.'}</div>}
        <div className="pivot-label"><strong>{result?items.get(result)?.name:part?items.get(part)?.name+' + 재료 선택':'아이템 재료 선택'}</strong>
          {part && <button onClick={reset}>재료 지우기</button>}</div>
        <div className="pivot-parts">{partIds.map(id=><button key={id} aria-label={items.get(id)?.name} title={items.get(id)?.name}
          aria-pressed={part===id||!!recipe?.[1].includes(id)} onClick={()=>{
            if (!part || result) {setPart(id);setResult('');return;}
            const pair=[...recipes].find(([, [a,b]])=>(a===part && b===id)||(a===id && b===part));
            if (pair) setResult(pair[0]);
          }}><Portrait entry={items.get(id)} eager/></button>)}</div>
        {recipe && <div className="pivot-formula">
          {recipe[1].map((id,i)=><span key={i}>{i===1 && '+ '}<Portrait entry={items.get(id)}/>{items.get(id)?.name}</span>)}
          <span>→ <Portrait entry={items.get(result)}/>{items.get(result)?.name}</span>
        </div>}
      </section>
      <section className="pivot-results">
        <strong aria-live="polite">다른 조합 {options.length}개 · 기물이 많이 겹치는 순</strong>
        {!options.length && <p>{!keep.length && !part?'기물이나 재료를 골라 보세요.':'조건이 맞는 다른 덱이 없어요. 재료를 바꾸거나 다른 기물을 추가해 보세요.'}</p>}
        {options.map(({guide,matchedIds,missingIds,focus,out})=>
          <button key={guide.deck.id} onClick={()=>compare(guide.deck.id,focus ?? {champion:matchedIds[0]})}>
            <strong>{guideTitle(guide)} <b>{matchedIds.length}명 유지</b></strong>
            {focus && <span className="pivot-item"><Portrait entry={items.get(focus.item)}/>{items.get(focus.item)?.name} → {name(focus.champion)}</span>}
            {!!matchedIds.length && <span className="pivot-keep">유지 · {matchedIds.map(name).join(', ')}</span>}
            {!!out.length && <span>교체 · {out.map(name).join(', ')}</span>}
            {!!missingIds.length && <span>추가 · {missingIds.map(name).join(', ')}</span>}
            <Icon name="arrow" size={16}/>
          </button>)}
      </section>
    </div>}
  </details>
}
