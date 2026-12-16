import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import type { DeckInput, GuideRequest } from '../types';
import library from '../guide-library.json';
import { champions, guides, guideTitle, itemExample, matchesTerm, name, searchFocus, type GuideFocus } from '../guide-index';
import { RecipePicker } from './RecipePicker';
import { FieldGuide, targetKey } from './FieldGuide';
import { BeginnerGuide } from './BeginnerGuide';
import { Bookmark, GuideCard, GuideShortcuts } from './GuideCards';
import { Modal } from './Modal';
import { Portrait } from './Portrait';
import { GuidePivot, type PivotDraft } from './GuidePivot';
import { Icon } from './Icon';
import { MatchGuide } from './MatchGuide';
import { DeckFinder } from './DeckFinder';
import { LevelGuide } from './LevelGuide';
import { rounds } from '../level-path';
import { modelReady } from '../roster-recommendations';
import { useStudyAccess } from './StudyBoundary';
import { matchKey, readMatch, starterStages, type Match } from '../match-plan';
import './guide-library.css';
import './field-guide.css';
import './guide-cards.css';

type Props = Omit<Parameters<typeof BeginnerGuide>[0], 'onPopout'> & {
  onPopout?:(level:GuideRequest)=>void;
  initialBuild?:string;
  initialRound?:string;
  initialPreview?:number;
  startFocused?:boolean;
  recommend?:boolean;
  conditions?:PivotDraft;
  onConditions?:(draft:PivotDraft)=>void;
  onRecommendationOpen?:(source:'추천'|'즐겨찾기'|'한 판')=>void;
  onCodeCopied?:()=>void;
  closeDetail?:Ref<()=>void>;
  onEdit?:(deck:DeckInput)=>void;
};
const lastKey = 'tftgg.guide.' + library.catalog.releaseId;
const firstMatch:Match = {id:'starter',stage:0,bought:[],crafted:[]};
const readyKey = 'tftgg.ready.' + library.catalog.releaseId;
type Build={id:'build';target:string;level:number;round?:string};
function checkedBuild(target:unknown,level:unknown,round?:unknown):Build|undefined {
  if (typeof target==='string' && typeof level==='number' && Number.isInteger(level) && level>=1 && level<=10 &&
      guides.some(g=>g.supported && g.deck.id===target && g.steps.length>=6)) {
    return {id:'build',target,level,round:rounds.find(r=>r.id===round)?.id};
  }
}
function prepared():Build|{id:string;level?:number;target?:never}|undefined {
  try {
    const value=JSON.parse(localStorage.getItem(readyKey) ?? 'null');
    if (value?.id==='build') return checkedBuild(value.target,value.level,value.round);
    if (value?.id==='match' && readMatch()) return {id:'match',level:undefined};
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
    if (Array.isArray(ids)) return new Set<string>(ids.filter(id=>guides.some(g=>g.deck.id===id)));
  } catch { /* Invalid or unavailable storage leaves the library usable. */ }
  return new Set<string>();
}

export function returnToRecommendations() {
  if (prepared()?.id!=='build') return;
  try {
    if (readMatch()) localStorage.setItem(readyKey,JSON.stringify({id:'match'}));
    else localStorage.removeItem(readyKey);
  } catch { /* Storage can be unavailable in a private window. */ }
}

function savedSnapshot() {
  try { return {match:localStorage.getItem(matchKey),saved:localStorage.getItem(savedKey)}; }
  catch { return; }
}

export function GuideLibrary(props: Props) {
  const auto = new URLSearchParams(location.search).has('auto');
  const preview=props.startFocused && !props.onPracticeLevel && [0,1,2].includes(props.initialPreview ?? -1)
    ?props.initialPreview:undefined;
  // The small Electron window cannot query game state. Keep it read-only.
  const checked=useStudyAccess(!window.tftgg || !!props.onPracticeLevel);
  const access=preview===undefined?checked:'unknown';
  const study=access==='ready';
  const [ready] = useState(()=>props.recommend && !props.startFocused ? undefined : prepared());
  const [build,setBuild]=useState<Build|undefined>(()=>checkedBuild(props.initialBuild,props.initialLevel,props.initialRound) ??
    ((auto || (props.startFocused && props.onPracticeLevel)) && ready?.target ? ready : undefined));
  const [recent,setRecent] = useState(()=>ready?.id==='match' || ready?.id==='build' ? '' : ready?.id ?? previousChoice(auto));
  const [choice, setChoice] = useState(()=>{
    if (build) return 'build';
    if (props.startFocused) return 'match';
    if (auto) return ready?.id ?? (recent ? '' : 'match');
    if (props.onPopout || props.recommend) return '';
    return ready?.id==='match' ? 'match' : previousChoice(false);
  });
  const [returnResult, setReturnResult] = useState('');
  const stage=useRef((ready?.id==='starter' && (auto || props.onPopout) ? ready.level : undefined) ?? props.initialLevel ?? 2);
  const lastGuide = guides.find(g=>g.deck.id===recent);
  const resumeTitle = recent==='starter' ? '배치와 장비 배우기' : lastGuide && guideTitle(lastGuide);
  const [mode, setMode] = useState<typeof tabs[number][0]>('all');
  const [condition, setCondition] = useState('all');
  const [query, setQuery] = useState('');
  const [part, setPart] = useState('');
  const [result, setResult] = useState('');
  const [priorGuide, setPriorGuide] = useState<{id:string; draft?:PivotDraft}>();
  const [detailDraft,setDetailDraft] = useState<PivotDraft>();
  const [focus, selectFocus] = useState<GuideFocus>();
  const [page, setPage] = useState(0);
  const [saved, setSaved] = useState(loadSaved);
  const [showSaved, setShowSaved] = useState(false);
  const savedButton = useRef<HTMLButtonElement>(null);
  const [warning, warn] = useState('');
  const [match,setMatch] = useState(readMatch);
  const [initialSnapshot]=useState(savedSnapshot);
  const snapshot=useRef(initialSnapshot);
  const [ended,setEnded] = useState(0);
  const [replacement,replace] = useState<Match>();
  const host = useRef<HTMLDivElement>(null);
  const previous = useRef('');
  const origin = useRef('');
  const guide = guides.find(g=>g.deck.id === choice);

  function prepare(id:string,level=2,target?:string,round?:string) {
    if (!props.onPopout && !auto && !(props.onPracticeLevel && (target || choice==='build'))) return;
    try {
      if (id) localStorage.setItem(readyKey,JSON.stringify({id,level,target,round}));
      else localStorage.removeItem(readyKey);
    } catch { warn('자동 열기 설정을 저장하지 못했어요.'); }
  }
  function remember(id: string) {
    try {
      localStorage.setItem(lastKey, id);
      if (auto && id) localStorage.setItem(targetKey,id);
    } catch { warn('이 창에서만 선택할 수 있어요. 다음 실행에는 선택이 저장되지 않아요.'); }
  }
  function selectBuild(target:string,level:number,round?:string) {
    const next=checkedBuild(target,level,round);
    if (!next) return;
    setBuild(next);
    setChoice('build');
    prepare('build',level,target,next.round);
  }
  function leaveBuild() {
    setBuild(undefined);
    setChoice(props.onPracticeLevel && study?'match':'');
    if (props.onPracticeLevel) prepare(match?'match':'');
    window.scrollTo(0,0);
  }
  function updateMatch(next?:Match) {
    setMatch(next);
    if (next && !match) props.onRecommendationOpen?.('한 판');
    try {
      if (next) localStorage.setItem(matchKey,JSON.stringify(next));
      else localStorage.removeItem(matchKey);
      if (snapshot.current) snapshot.current.match=next?JSON.stringify(next):null;
      warn('');
      if (next) prepare('match');
    } catch { warn('기기에 저장할 수 없어 이 창에서만 체크할 수 있어요.'); }
  }
  function enterMatch(next:Match) {
    replace(undefined);
    if (!study) { setChoice('match');return; }
    if (next!==match) updateMatch(next);
    setChoice('match');
    if (match) {
      prepare('match');
      props.onRecommendationOpen?.('한 판');
    }
  }
  function startMatch(id:string,preferred?:GuideFocus,initialStage=0) {
    if (match?.id===id) return enterMatch(match);
    const next = {id,preferred,stage:initialStage,bought:[],crafted:[]};
    if (match) replace(next);
    else enterMatch(next);
  }
  function leaveMatch() {
    show('');
    setReturnResult('');
    previous.current='';
    requestAnimationFrame(()=>{
      const root=host.current;
      const start=root?.querySelector<HTMLButtonElement>('.match-banner');
      (start?.offsetWidth ? start : savedButton.current ?? root?.querySelector('button'))?.focus({preventScroll:true});
      window.scrollTo(0,0);
    });
  }
  function show(id:string, target?:GuideFocus, recommendation?:PivotDraft) {
    setPriorGuide(undefined);
    setDetailDraft(undefined);
    const pick = document.activeElement?.getAttribute('data-pick');
    if (recommendation) {
      setReturnResult(id);
      props.onRecommendationOpen?.('추천');
    }
    if(id==='starter' && pick !== 'resume') stage.current=2;
    if (id) origin.current = pick ? '[data-pick="'+pick+'"]' : '[data-guide="'+id+'"]';
    previous.current = choice;
    prepare(id, id === 'starter' ? stage.current : 2);
    if (id) setRecent(id);
    setChoice(id);
    selectFocus(target);
    if (id) remember(id);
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
      if (snapshot.current) snapshot.current.saved=JSON.stringify([...next]);
      warn('');
    } catch { warn('즐겨찾기를 기기에 저장하지 못했어요. 이 창에서만 유지돼요.'); }
  }
  useLayoutEffect(()=>{
    function sync(event?:StorageEvent) {
      if (event && event.key!==null && event.key!==matchKey && event.key!==savedKey) return;
      const latest=savedSnapshot();
      if (!latest) return;
      if (latest.saved!==snapshot.current?.saved) setSaved(loadSaved());
      if (latest.match!==snapshot.current?.match) {
        const next = readMatch();
        setMatch(next);
        if (!next) setEnded(n=>n+1);
        replace(undefined);
      }
      snapshot.current=latest;
    }
    window.addEventListener('storage', sync);
    // Activity suspends the listener while the trial shows an exercise. Only
    // replace state when storage changed, preserving failed local writes.
    sync();
    return () => window.removeEventListener('storage',sync);
  },[]);
  useEffect(()=>{
    // The passive window can mount just before the main window finishes its selection.
    // Take one late selection, but never redirect a player already using this window.
    if (!auto || ready) return;
    const stop=()=>{
      window.removeEventListener('storage',resume);
      window.removeEventListener('pointerdown',stop,true);
      window.removeEventListener('keydown',stop,true);
    };
    function resume(event?:StorageEvent) {
      if (event && event.key!==readyKey && event.key!==matchKey) return;
      const target=prepared();
      if (!target) return;
      stop();
      if (target.target) setBuild(target);
      else if (target.id==='match') setMatch(readMatch());
      else setRecent(target.id);
      if (target.id==='starter' && target.level) stage.current=target.level;
      setChoice(target.id);
    }
    window.addEventListener('storage',resume);
    window.addEventListener('pointerdown',stop,true);
    window.addEventListener('keydown',stop,true);
    resume();
    return stop;
  },[auto,ready]);
  useEffect(() => {
    if (choice) {
      window.scrollTo(0,0);
      if (choice!=='match') host.current?.querySelector('button')?.focus({preventScroll:true});
    } else if (previous.current && props.recommend && !returnResult) {
      savedButton.current?.focus();
    } else if (previous.current && !props.recommend) {
      const button = origin.current && host.current?.querySelector<HTMLElement>(origin.current);
      if (button) {
        button.focus({preventScroll:true});
        button.scrollIntoView({block:'center'});
      } else host.current?.querySelector<HTMLInputElement>('.search-input input')?.focus();
    }
  }, [choice,props.recommend,returnResult]);
  const onBack = () => show('');
  useImperativeHandle(props.closeDetail,()=>()=>{
    if (choice) prepare('');
    origin.current='';
    previous.current='';
    setChoice('');
    setShowSaved(false);
    replace(undefined);
    setReturnResult('');
    setPriorGuide(undefined);
    setDetailDraft(undefined);
  });
  const onPopout = props.onPopout && ((level: number) => { if (choice) remember(choice); props.onPopout!(level); });
  const terms = query.trim().toLowerCase().split(/\s+/);
  const filtered = guides.filter(g => {
    if (mode === 'easy' && !g.easyStart) return false;
    if (mode === 'saved' && !saved.has(g.deck.id)) return false;
    if (condition === 'unlocked' && (!g.supported || g.gates.length)) return false;
    if (condition === 'repeated' && g.deck.sampleBoards < 2) return false;
    if (part && !itemExample(g,part,result)) return false;
    return terms.every(word => matchesTerm(g.terms,word) || matchesTerm(guideTitle(g),word));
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

  const banner = <button className="match-banner" onClick={()=>enterMatch(match ?? firstMatch)}>
    <Icon name="arrow" size={16}/>{match?'한 판 이어하기':'한 판으로 돌아가기'}
  </button>;
  return <div className="guide-library" ref={host}>
    {warning && <p className="save-warning" role="alert">{warning}</p>}
    {study && replacement && <Modal title="이번 판의 덱을 바꿀까요?" onClose={()=>replace(undefined)}>
      <p>현재 구매·장비 체크와 직접 배치를 지우고 새 덱의 {starterStages[replacement.stage].label}부터 시작해요.</p>
      <div className="button-row"><button className="button" onClick={()=>replace(undefined)}>취소</button>
        <button className="button primary" onClick={()=>enterMatch(replacement)}>덱 바꾸기</button></div>
    </Modal>}
    {(choice==='match' || choice==='build') && props.onPracticeLevel && modelReady && <DeckFinder active={choice==='match' && study} onPick={(id,level,round)=>{
      props.onRecommendationOpen?.('추천');
      selectBuild(id,level,round);
    }}/>}
    {choice==='build' && build ? <LevelGuide key={build.target} id={build.target} initialLevel={build.level} initialRound={build.round} onClose={leaveBuild}
      onPractice={study?props.onPracticeLevel:undefined} readOnly={!study || !props.onPracticeLevel}
      inline={{onLevel:props.onPracticeLevel?(level,round)=>selectBuild(build.target,level,round):undefined,
        onPopout:props.onPopout && ((level,round)=>props.onPopout!({build:build.target,level,round}))}}/> :
      choice==='match' ? <MatchGuide key={`${match?.id ?? firstMatch.id}:${ended}`} match={match ?? firstMatch} onUpdate={updateMatch} onCodeCopied={props.onCodeCopied}
      access={access} initialPreview={preview}
      onPracticeLevel={props.onPracticeLevel}
      onPopout={props.onPopout && (stage=>{enterMatch(match ?? firstMatch);props.onPopout!(stage===undefined?'match':{matchStage:stage});})}
      onBack={leaveMatch} onEnd={()=>{updateMatch();prepare('');window.scrollTo(0,0);}}/> :
      guide ? <FieldGuide key={guide.deck.id} guide={guide} initialFocus={focus} onEdit={study?props.onEdit:undefined} recommend={props.recommend} onCodeCopied={props.onCodeCopied}
      onPracticeLevel={study?props.onPracticeLevel:undefined}
      playing={match?.id===choice} onPlay={study && guide.steps.length>=6 ? target=>startMatch(choice,target) : undefined}
      saved={saved.has(guide.deck.id)} onSave={props.recommend || onPopout ? ()=>save(guide.deck.id) : undefined}
      compare={compare} pivotDraft={detailDraft} priorGuide={priorGuide?.id ?? ''} onBack={onBack} onPopout={onPopout}/> :
      choice === 'starter' ? <BeginnerGuide {...props} key={choice} onStage={level=>{stage.current=level;prepare('starter',level)}}
        onPracticeLevel={study?props.onPracticeLevel:undefined}
        playing={match?.id==='starter'} onPlay={study?index=>startMatch('starter',undefined,index):undefined}
        compare={compare} pivotDraft={detailDraft} initialLevel={stage.current} onBack={onBack} onPopout={onPopout}/> :
      props.recommend ? <main className="beginner recommendation-page">
        {banner}
        <header className="recommend-heading">
          <h1>맞춤 추천</h1>
          <p>챔피언이나 아이템을 하나만 골라도 덱을 추천해요.</p>
          <button className="button" ref={savedButton} aria-haspopup="dialog" onClick={()=>setShowSaved(true)}>
            <Bookmark active={saved.size>0}/>즐겨찾기{saved.size>0 && <b>{saved.size}</b>}
          </button>
        </header>
        <GuidePivot current="" roster={[]} draft={props.conditions} onConditions={props.onConditions} compare={show} returnResult={returnResult}/>
        <p className="recommend-source">한국 랭크 · {collected} 적재 · 경기 전 연습용</p>
        {showSaved && <Modal title="즐겨찾기" className="saved-guides" onClose={()=>setShowSaved(false)}>
          {!saved.size && <p>공략에서 즐겨찾기를 누르면 이 기기에 저장돼요.</p>}
          {[...saved].reverse().map(id=>{
            const row = guides.find(g=>g.deck.id===id)!;
            return <button key={id} onClick={()=>{
              setShowSaved(false);
              setReturnResult('');
              props.onRecommendationOpen?.('즐겨찾기');
              show(id);
            }}>
              <strong>{guideTitle(row)} · {row.steps.length}명</strong>
              <span>{row.steps.map(u=><Portrait key={u.instanceId} entry={champions.get(u.characterId)}/>)}</span>
              <span className="sr-only">{row.steps.map(u=>name(u.characterId)).join(', ')}</span>
              <Icon name="arrow" size={16}/>
            </button>;
          })}
        </Modal>}
      </main> : <main className="beginner library-list">
        {(match || (!hasCondition && (props.onPopout || auto))) && banner}
        <header className="first-heading">
          <div><h1>{onPopout?'메타 덱':'이번 판 덱 고르기'}</h1><p>한국 랭크 · {guides.length}개 조합 · {collected} 적재</p></div>
          {onPopout && <div className="first-actions"><button aria-label="작은 창으로 보기" className="button" onClick={() => onPopout(2)}><Icon name="external" size={16}/><span>작은 창<span className="popout-suffix">으로 보기</span></span></button></div>}
        </header>
        {(auto || onPopout) && resumeTitle && <button className="resume-choice" data-pick="resume" onClick={()=>show(recent)}>
          지난 덱 이어 보기 <strong>{resumeTitle}</strong><Icon name="arrow" size={16}/></button>}
        <GuideShortcuts show={show}/>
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
      </main>}
  </div>;
}
