import { useEffect, useState, useRef } from 'react';
import { champions, guides, guideTitle, items, name, normalize, partIds, recipes, type GuideFocus } from '../guide-index';
import { rosterMatches, compareCandidates } from '../roster';
import { readAccess } from '../practice-access';
import { Portrait } from './Portrait';
import { Icon } from './Icon';
import './guide-pivot.css';

function formatNames(ids: string[]) {
  const counts = new Map<string, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts.entries()].map(([id, n]) => n > 1 ? `${name(id)} ×${n}` : name(id)).join(', ');
}

// Each selected copy can be retained once. A recipe is a filter, not an assumed inventory.
export function pivotOptions(current:string, keep:string[], part:string, result:string, owned:string[] = []) {
  const counts = new Map<string,number>();
  for (const id of keep) counts.set(id,(counts.get(id) ?? 0)+1);
  if (!keep.length && !part && !owned.length) return [];
  return guides.flatMap(guide=>{
    if (guide.deck.id===current || guide.deck.unitIds.length < 6) return [];
    const match=rosterMatches(guide.deck,counts);
    if (keep.length && !match.matchedIds.length) return [];
    const gear = guide.gear.filter(e=>part && recipes.get(e.item)?.includes(part) && (!result || e.item===result));
    if (part && !gear.length) return [];
    const equipment = owned.flatMap(item=>{
      const entries=guide.gear.filter(e=>e.item===item);
      return entries.find(e=>match.matchedIds.includes(e.champion)) ?? entries[0] ?? [];
    });
    if (owned.length && !equipment.length) return [];
    match.matchingItemIds=equipment.map(e=>e.item);
    const craftWearerMatch = part ? Number(gear.some(e=>match.matchedIds.includes(e.champion))) : 0;
    const retainedWearers=equipment.filter(e=>match.matchedIds.includes(e.champion)).length + craftWearerMatch;
    const focus = gear.find(e=>match.matchedIds.includes(e.champion)) ?? gear[0] ?? equipment[0];
    const out=[...keep];
    for (const id of match.matchedIds) out.splice(out.indexOf(id),1);
    return [{...match,guide,focus,out,equipment,retainedWearers}];
  }).sort((a,b)=>b.matchedIds.length-a.matchedIds.length || b.equipment.length-a.equipment.length ||
    b.retainedWearers-a.retainedWearers || b.guide.deck.sampleBoards-a.guide.deck.sampleBoards ||
    compareCandidates(a,b)).slice(0,3);
}

export type PivotDraft = {keep:string[]; part:string; result:string; owned:string[]};
export type PivotCompare = (id:string,focus?:GuideFocus,draft?:PivotDraft)=>void;
type Props = {current:string; roster:string[]; compare:PivotCompare;
  draft?:PivotDraft};
export function GuidePivot({current,roster,compare,draft}:Props) {
  const [open,toggle]=useState(!!draft);
  const [access,setAccess]=useState<'checking'|'ready'|'blocked'>('checking');
  const rosterKey=roster.join(',');
  const [selection,setSelection]=useState({rosterKey,keep:draft?.keep ?? roster});
  const select=(keep:string[])=>setSelection({rosterKey,keep});
  // A stage change replaces the board, but the chosen recipe still applies.
  if (selection.rosterKey!==rosterKey) select(roster);
  const {keep}=selection;
  const [part,setPart]=useState(draft?.part ?? '');
  const [result,setResult]=useState(draft?.result ?? '');
  const [query,search]=useState('');
  const [owned,setOwned]=useState<string[]>(draft?.owned ?? []);
  const [itemQuery,searchItem]=useState('');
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
  const options=ready ? pivotOptions(current,keep,part,result,owned) : [];
  const foundItems=normalize(itemQuery) ? [...items.values()].filter(item=>
    !item.id.startsWith('DA_Component_') && !owned.includes(item.id) && normalize(item.name).includes(normalize(itemQuery))
    && guides.some(g=>g.gear.some(e=>e.item===item.id))).slice(0,8) : [];
  const other=normalize(query) ? [...champions.keys()].filter(id=>normalize(name(id)).includes(normalize(query)) && !roster.includes(id) && !keep.includes(id)).slice(0,8) : [];
  const extras=keep.filter(id=>!roster.includes(id));
  const recipe=[...recipes].find(([id])=>id===result);
  const reset=()=>{setPart('');setResult('')};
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
    <summary data-pick="recommend"><Icon name="search" size={17}/>{current?'다른 덱 찾기':'내 기물로 덱 추천'} <span>경기 전 연습</span><Icon name="chevron" size={16}/></summary>
    {open && !ready && <p role="status">{access==='checking'?'게임 실행 확인 중…':'게임이 종료된 것을 확인한 뒤 비교할 수 있어요.'}</p>}
    {ready && <div className="pivot-grid">
      <section>
        <div className="pivot-label"><strong>남길 기물 {keep.length}명</strong>
          {(keep.length>0 || roster.length>0) && <button onClick={()=>select(keep.length?[]:roster)}>{keep.length?'모두 빼기':'배치 불러오기'}</button>}</div>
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
        <input type="search" placeholder="챔피언 추가 · 예: 카이사" aria-label="다른 기물 추가" value={query} onChange={e=>search(e.target.value)}/>
        {normalize(query) && <div className="pivot-members">{other.length?other.map(id=>
          <button key={id} onClick={()=>{select([...keep,id]);search('')}}><Portrait entry={champions.get(id)}/>{name(id)} +</button>):'추가할 기물이 없어요.'}</div>}
        {!current && <>
          <input type="search" placeholder="완성 아이템 추가 · 예: 구인수" aria-label="완성 아이템 추가" value={itemQuery} onChange={e=>searchItem(e.target.value)}/>
          <div className="pivot-members">
            {owned.map(id=><button key={id} aria-pressed="true" onClick={()=>setOwned(owned.filter(x=>x!==id))}>
              <Portrait entry={items.get(id)}/>{items.get(id)?.name} ×</button>)}
            {foundItems.map(item=><button key={item.id} onClick={()=>{setOwned([...owned,item.id]);searchItem('')}}>
              <Portrait entry={item}/>{item.name} +</button>)}
            {normalize(itemQuery) && !foundItems.length && '추가할 장비 기록이 없어요.'}
          </div>
        </>}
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
        <strong aria-live="polite">후보 {options.length}개 · 기물{owned.length || part?' → 장비':''} · 관측순</strong>
        {!options.length && <p>{!keep.length && !part && !owned.length?'기물이나 아이템을 골라 보세요.':'일치하는 덱이 없어요. 기물이나 아이템 조건을 줄여 보세요.'}</p>}
        {options.map(({guide,matchedIds,missingIds,focus,out,equipment})=>{
          const badges = [...new Map([focus,...equipment].filter((e): e is NonNullable<typeof e> => Boolean(e))
            .map(e=>[`${e.item}:${e.champion}`,e])).values()];
          const summary = [
            keep.length>0 && `${matchedIds.length}/${keep.length}명 유지`,
            owned.length>0 && `장비 ${equipment.length}/${owned.length}개`,
            `관측 ${guide.deck.sampleBoards}회`,
          ].filter(Boolean).join(' · ');
          return <button key={guide.deck.id} onClick={()=>{
            compare(guide.deck.id,focus ?? {champion:matchedIds[0]},{keep,part,result,owned});
          }}>
            <strong>{guideTitle(guide)} <b>{summary}</b></strong>
            {badges.map(e=><span key={`${e.item}:${e.champion}`} className="pivot-item"><Portrait entry={items.get(e.item)}/>{items.get(e.item)?.name} → {name(e.champion)}</span>)}
            {!!matchedIds.length && <span className="pivot-keep">유지 · {formatNames(matchedIds)}</span>}
            {!!out.length && <span>교체 · {formatNames(out)}</span>}
            {!!missingIds.length && <span>추가 · {formatNames(missingIds)}</span>}
            <Icon name="arrow" size={16}/>
          </button>;
        })}
      </section>
    </div>}
  </details>
}
