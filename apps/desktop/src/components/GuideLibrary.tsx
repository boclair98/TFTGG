import { useEffect, useRef, useState } from 'react';
import library from '../guide-library.json';
import { guides, guideTitle, itemExample, searchFocus, normalize, type GuideFocus } from '../guide-index';
import { RecipePicker } from './RecipePicker';
import { FieldGuide, targetKey } from './FieldGuide';
import { BeginnerGuide } from './BeginnerGuide';
import { GuideCard, GuideShortcuts } from './GuideCards';
import { GuidePivot, type PivotDraft } from './GuidePivot';
import { Icon } from './Icon';
import './guide-library.css';
import './field-guide.css';
import './guide-cards.css';

type Props = Parameters<typeof BeginnerGuide>[0];
const lastKey = 'tftgg.guide.' + library.catalog.releaseId;
const readyKey = 'tftgg.ready.' + library.catalog.releaseId;
function prepared() {
  try {
    const value=JSON.parse(localStorage.getItem(readyKey) ?? 'null');
    if (value?.id==='starter' && [2,5,7].includes(value.level)) return {id:'starter',level:Number(value.level)};
    const guide=guides.find(g=>g.deck.id===value?.id);
    if (guide) return {id:guide.deck.id,level:undefined};
  } catch { /* Default to browsing. */ }
}

const savedKey = 'tftgg.favorites.' + library.catalog.releaseId;
const pageSize = 12;
const collected = new Date(library.asOf).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });
const tabs = [['all','전체'],['easy','저비용 시작'],['saved','즐겨찾기']] as const;

function previousChoice(auto:boolean) {
  try {
    const last = localStorage.getItem(lastKey);
    const ids = auto ? [localStorage.getItem(targetKey), last] : [last];
    return ids.find(id=>id === 'starter' || guides.some(g=>g.deck.id === id)) ?? '';
  } catch { return ''; }
}

function loadSaved() {
  try {
    const ids:unknown = JSON.parse(localStorage.getItem(savedKey) ?? '[]');
    if (Array.isArray(ids)) return new Set(guides.filter(g=>ids.includes(g.deck.id)).map(g=>g.deck.id));
  } catch { /* Invalid or unavailable storage leaves the library usable. */ }
  return new Set<string>();
}

export function GuideLibrary(props: Props) {
  const auto = new URLSearchParams(location.search).has('auto');
  const [ready] = useState(()=>auto ? prepared() : undefined);
  const [recent,setRecent] = useState(()=>ready?.id ?? previousChoice(auto));
  const [choice, setChoice] = useState(auto ? ready?.id ?? '' : recent);
  const stage=useRef(ready?.level ?? props.initialLevel ?? 2);
  const lastGuide = guides.find(g=>g.deck.id===recent);
  const resumeTitle = recent==='starter' ? '두 명부터 배우기' : lastGuide && guideTitle(lastGuide);
  const [mode, setMode] = useState<typeof tabs[number][0]>('all');
  const [condition, setCondition] = useState('all');
  const [query, setQuery] = useState('');
  const [part, setPart] = useState('');
  const [result, setResult] = useState('');
  const [priorGuide, setPriorGuide] = useState<{id:string; draft?:PivotDraft}>();
  const [detailDraft,setDetailDraft] = useState<PivotDraft>();
  const [focus, selectFocus] = useState<GuideFocus>();
  const [draft,setDraft] = useState<PivotDraft>();
  const [page, setPage] = useState(0);
  const [saved, setSaved] = useState(loadSaved);
  const [warning, warn] = useState('');
  const host = useRef<HTMLDivElement>(null);
  const previous = useRef('');
  const origin = useRef('');
  const guide = guides.find(g=>g.deck.id === choice);

  function prepare(id:string,level=2) {
    if (!props.onPopout && !auto) return;
    try {
      if (id) localStorage.setItem(readyKey,JSON.stringify({id,level}));
      else localStorage.removeItem(readyKey);
    } catch { warn('자동 열기 설정을 저장하지 못했어요.'); }
  }
  function remember(id: string) {
    try {
      localStorage.setItem(lastKey, id);
      if (auto && id) localStorage.setItem(targetKey,id);
    } catch { warn('이 창에서만 선택할 수 있어요. 다음 실행에는 선택이 저장되지 않아요.'); }
  }
  function show(id:string, target?:GuideFocus, recommendation?:PivotDraft) {
    setPriorGuide(undefined);
    setDetailDraft(undefined);
    const pick = recommendation ? 'recommend' : document.activeElement?.getAttribute('data-pick');
    if(id==='starter' && pick !== 'resume') stage.current=2;
    if (id) setDraft(recommendation);
    if (id) origin.current = pick ? '[data-pick="'+pick+'"]' : '[data-guide="'+id+'"]';
    previous.current = choice;
    prepare(id, id === 'starter' ? stage.current : 2);
    if (id) setRecent(id);
    setChoice(id);
    selectFocus(target);
    remember(id);
  }
  function compare(id:string,target?:GuideFocus,conditions?:PivotDraft) {
    prepare(id,stage.current);
    setRecent(id);
    setDetailDraft(!target && priorGuide?.id===id ? priorGuide.draft : undefined);
    setPriorGuide({id:choice,draft:conditions});
    setChoice(id);
    selectFocus(target);
    remember(id);
  }
  function save(id:string) {
    const next = new Set(saved);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSaved(next);
    try {
      localStorage.setItem(savedKey, JSON.stringify([...next]));
      warn('');
    } catch { warn('즐겨찾기를 기기에 저장하지 못했어요. 이 창에서만 유지돼요.'); }
  }
  useEffect(()=>{
    function sync(event:StorageEvent) {
      if (event.key === savedKey || event.key === null) setSaved(loadSaved());
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage',sync);
  },[]);
  useEffect(() => {
    if (choice) {
      window.scrollTo(0,0);
      host.current?.querySelector('button')?.focus({preventScroll:true});
    } else if (previous.current) {
      const button = origin.current && host.current?.querySelector<HTMLElement>(origin.current);
      if (button) {
        button.focus({preventScroll:true});
        button.scrollIntoView({block:'center'});
      } else host.current?.querySelector<HTMLInputElement>('.search-input input')?.focus();
    }
  }, [choice]);
  const onBack = () => show('');
  const onPopout = props.onPopout && ((level: number) => { if (choice) remember(choice); props.onPopout!(level); });
  const terms = query.trim().toLowerCase().split(/\s+/);
  const filtered = guides.filter(g => {
    if (mode === 'easy' && !g.easyStart) return false;
    if (mode === 'saved' && !saved.has(g.deck.id)) return false;
    if (condition === 'unlocked' && (!g.supported || g.gates.length)) return false;
    if (condition === 'repeated' && g.deck.sampleBoards < 2) return false;
    if (part && !itemExample(g,part,result)) return false;
    return terms.every(word => g.terms.includes(word) || normalize(guideTitle(g)).includes(word));
  });
  const hasCondition = Boolean(query.trim() || part || result || mode !== 'all' || condition !== 'all');
  const pages = Math.ceil(filtered.length / pageSize);
  const current = Math.min(page,Math.max(0,pages-1));
  const pageList = [...new Set([0,pages-1,current-1,current,current+1].filter(n => n >= 0 && n < pages))].sort((a,b) => a - b);
  function pageTo(n:number) {
    setPage(n);
    host.current?.querySelector('.library-filters')?.scrollIntoView({block:'start'});
    requestAnimationFrame(()=>host.current?.querySelector<HTMLElement>('.guide-result')?.focus({preventScroll:true}));
  }
  function clear() {
    setQuery(''); setMode('all'); setPart(''); setResult(''); setCondition('all'); setPage(0);
    host.current?.querySelector<HTMLInputElement>('.search-input input')?.focus();
  }

  return <div className="guide-library" ref={host}>
    {warning && <p className="save-warning" role="alert">{warning}</p>}
    {guide ? <FieldGuide key={guide.deck.id} guide={guide} initialFocus={focus}
      compare={compare} pivotDraft={detailDraft} priorGuide={priorGuide?.id ?? ''} onBack={onBack} onPopout={onPopout}/> :
      choice === 'starter' ? <BeginnerGuide {...props} key={choice} onStage={level=>{stage.current=level;prepare('starter',level)}} compare={compare} pivotDraft={detailDraft} initialLevel={stage.current} onBack={onBack} onPopout={onPopout}/> :
      <main className="beginner library-list">
        <header className="first-heading">
          <div><h1>이번 판 덱 고르기</h1><p>처음이라면 상점에서 바로 찾을 수 있는 나르와 올라프로 시작해 보세요.</p></div>
          {onPopout && <div className="first-actions"><button className="button" onClick={() => onPopout(2)}><Icon name="external" size={16}/>작은 창으로 보기</button></div>}
        </header>
        {auto && resumeTitle && <button className="resume-choice" data-pick="resume" onClick={()=>show(recent)}>
          지난 덱 이어 보기 <strong>{resumeTitle}</strong><Icon name="arrow" size={16}/></button>}
        <GuideShortcuts show={show}/>
        <div className="browse-caption">
          <h2>덱 찾아보기</h2><span>한국 랭크 · {guides.length}개 조합 · {collected} 수집</span>
          {onPopout && <GuidePivot current="" roster={[]} draft={draft} compare={show}/>}
          {props.onPractice && <button onClick={props.onPractice}><Icon name="board" size={16}/>내 기물로 덱 연습<Icon name="arrow" size={14}/></button>}
        </div>
        <div className="library-filters">
          <div className="library-tabs" role="group" aria-label="덱 분류">
            {tabs.map(([key,label]) =>
              <button key={key} aria-pressed={mode === key} onClick={() => {setMode(key);setPage(0);}}>{label}
                {key === 'saved' && saved.size > 0 && <span>{saved.size}</span>}
              </button>)}
          </div>
          <label className="search-input"><Icon name="search" />
            <input type="search" aria-label="공략 검색" placeholder="챔피언, 특성, 아이템" value={query}
              onChange={e => { setQuery(e.target.value); setPage(0); }}/>
            <span role="status">{filtered.length}개</span>
          </label>
          <select className="library-condition" aria-label="덱 조건" value={condition}
            onChange={e => { setCondition(e.target.value); setPage(0); }}>
            <option value="all">모든 조건</option>
            <option value="unlocked">해금 없음</option>
            <option value="repeated">2회 이상 관측</option>
          </select>
          {hasCondition && <button type="button" className="button ghost compact library-clear" onClick={clear}>조건 지우기<Icon name="close" size={15}/></button>}
        </div>
        <RecipePicker part={part} result={result} easy={mode==='easy'} onChange={(id,item)=>{
          setPart(id); setResult(item); setPage(0);
        }}/>
        <div className="guide-results">
          {filtered.slice(current * pageSize, (current+1)*pageSize).map(row =>
            <GuideCard key={row.deck.id} guide={row} saved={saved.has(row.deck.id)} focus={searchFocus(row,query,part,result)}
              onSave={()=>save(row.deck.id)} onOpen={target=>show(row.deck.id,target ??
                (mode === 'easy' && row.easyStart ? {...row.easyStart,opening:true} : undefined))}/>)}
        </div>
        {!filtered.length ? <div className="guide-no-result"><p>{mode === 'saved' && !saved.size ?
          '마음에 드는 덱에서 북마크를 누르면 여기에 모여요.' : '이 조건으로 수집한 조합이 없어요.'}</p>
          <button className="button" onClick={clear}>검색 초기화</button></div>
          : pages > 1 && <div className="guide-pagination">
            <button className="button" disabled={!current} onClick={() => pageTo(current-1)}>이전</button>
            {pageList.map((n,i) => <span key={n} className="guide-page-item">{i > 0 && n > pageList[i-1]+1 && <span aria-hidden="true">…</span>}
              <button type="button" className={`button compact guide-page ${n === current ? 'current' : ''}`}
                aria-label={`${n+1}페이지${n === current ? ' (현재)' : ''}`} aria-current={n === current ? 'page' : undefined}
                onClick={() => pageTo(n)}>{n+1}</button></span>)}
            <button className="button" disabled={current+1 === pages} onClick={() => pageTo(current+1)}>다음</button>
          </div>}
        {onPopout && <p className="library-source">한국 랭크 · {guides.length}개 조합 · {collected} 수집</p>}
      </main>}
  </div>;
}
