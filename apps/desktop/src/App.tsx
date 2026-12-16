import { Activity, lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, copyText, errorMessage, getApiBaseUrl, setApiBaseUrl } from './api';
import { compositionDeck, duplicateDeckUnit, fillEmptyCells, mirrorDeck, moveDeckUnit, deckInput, deckSignature, displayDate, emptyDeck, exportDeckJson, MAX_UNITS, newUnit, parseDeckJson, validateDeck, validateDraftDeck } from './model';
import type { AppInfo, Catalog, Composition, Deck, DeckInput, DeckUnit, GuideRequest } from './types';
import { Board } from './components/Board';
import { Brand, RiotNotice } from './components/Brand';
import { Icon } from './components/Icon';
import { Modal } from './components/Modal';
import { Portrait } from './components/Portrait';
import { UnitEditor } from './components/UnitEditor';
import { MyDecks, ObservedCompositions } from './components/DataViews';
import { CatalogView } from './components/CatalogView';
import { ClientPresence } from './components/ClientPresence';
import { GamePreparation, PlannerCodeInGuide } from './components/GamePreparation';
import { PracticeView } from './components/PracticeView';
import { starterSet } from './components/BeginnerGuide';
import { GuideLibrary, returnToRecommendations } from './components/GuideLibrary';
import type { PivotDraft } from './components/GuidePivot';
import library from './guide-library.json';
import { useDraftPersistence } from './useDraftPersistence';

import { StudyContent, useStudyAccess } from './components/StudyBoundary';
import type { Lesson } from './coach';
const ReviewView=lazy(()=>import('./components/ReviewView').then(m=>({default:m.ReviewView})));
const ReplayStudio=lazy(()=>import('./components/ReplayStudio').then(m=>({default:m.ReplayStudio})));
const CoachingLab=lazy(()=>import('./components/CoachingLab').then(m=>({default:m.CoachingLab})));
type View = 'review' | 'beginner' | 'builder' | 'decks' | 'observed' | 'catalog' | 'settings' | 'practice' | 'journal' | 'lab';
type Dialog = { type: 'import' | 'export' | 'share-input' } | { type: 'share-result'; code: string }
  | { type: 'confirm'; title: string; description: string; action: () => void; destructive?: boolean } | null;

const bundledCatalog:Catalog = {
  ...library.catalog, source:'bundle', fetchedAt:library.asOf, traits:[], augments:[],
  capabilities:{synergyRules:false,gamePlannerCodes:false},
};

async function fetchCatalog(releaseId?: string) {
  const value = await api<Catalog>('GET', releaseId ? `/api/v1/catalog/${encodeURIComponent(releaseId)}` : '/api/v1/catalog');
  if (!value.releaseId || !Array.isArray(value.champions) || !Array.isArray(value.items)
    || (releaseId && value.releaseId !== releaseId)) throw new Error('덱 버전에 맞는 카탈로그 응답을 확인할 수 없습니다.');
  return value;
}

function useDraftHistory() {
  const [value, setValue] = useState<DeckInput>(emptyDeck());
  const past = useRef<DeckInput[]>([]); const future = useRef<DeckInput[]>([]);
  const current = useRef(value); current.current = value;
  const [version, setVersion] = useState(0);
  function update(next: DeckInput) {
    if (deckSignature(next) === deckSignature(current.current)) return;
    past.current = [...past.current.slice(-79), current.current]; future.current = [];
    current.current = next; setValue(next); setVersion(v => v + 1);
  }
  function replace(next: DeckInput) { past.current = []; future.current = []; current.current = next; setValue(next); setVersion(v => v + 1); }
  function undo() { const previous = past.current.pop(); if (!previous) return; future.current.push(current.current); current.current = previous; setValue(previous); setVersion(v => v + 1); }
  function redo() { const next = future.current.pop(); if (!next) return; past.current.push(current.current); current.current = next; setValue(next); setVersion(v => v + 1); }
  return { value, current, update, replace, undo, redo, canUndo: past.current.length > 0, canRedo: future.current.length > 0, version };
}

function SettingsView({ onChange, notify, disabled, onClearDraft, draftAvailable }: { onChange: () => void; notify: (message: string) => void; disabled: boolean; onClearDraft: () => void; draftAvailable: boolean }) {
  const [url, setUrl] = useState(''); const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [pending, setPending] = useState(false); const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    getApiBaseUrl().then(value => { if (active) setUrl(value); }).catch(error => { if (active) setError(errorMessage(error)); });
    window.tftgg?.getAppInfo().then(value => { if (active) setAppInfo(value); }).catch(() => {});
    return () => { active = false; };
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (disabled) return; setPending(true); setError('');
    try { await setApiBaseUrl(url); onChange(); notify('연결 주소를 저장했어요.'); }
    catch (error) { setError(errorMessage(error)); } finally { setPending(false); }
  }
  return <section className="page-content settings-page"><div className="page-heading"><h1>설정</h1></div>
    <ClientPresence />
    {appInfo?.tokenStorage === 'memory-only' && <p className="error-box" role="alert">이 기기에서 인증 정보를 안전하게 저장할 수 없습니다. 종료 전 덱 JSON을 내보내 주세요.</p>}
    <details className="panel settings-panel settings-disclosure">
      <summary>덱 저장·연결<Icon name="chevron" size={16} /></summary>
      <form onSubmit={submit}>
        <label htmlFor="api-url">TFTGG API 주소</label>
        <input id="api-url" type="url" required value={url} disabled={disabled || pending} onChange={event => setUrl(event.target.value)} placeholder="http://127.0.0.1:8080" spellCheck={false} />
        {error && <p className="field-error" role="alert">{error}</p>}
        <button className="button primary" disabled={pending || disabled} type="submit">{pending ? '저장 중…' : '주소 저장·다시 연결'}</button>
      </form>
      <p className="hint">서버 주소마다 별도의 내 덱과 초안을 사용합니다. 덱은 JSON으로 보관할 수 있어요.</p>
      <button className="button ghost danger-text" disabled={disabled || !draftAvailable} onClick={onClearDraft}>이 기기 초안 지우기</button>
    </details>
    <details className="panel settings-panel settings-disclosure">
      <summary>앱 정보<Icon name="chevron" size={16} /></summary>
      {appInfo && <p className="muted">TFTGG {appInfo.version} · {appInfo.updateMessage}</p>}
      <p className="hint">기물과 장비 이미지 © Riot Games · Data Dragon</p>
    </details>
    <RiotNotice/>
  </section>;
}

function GuideHeader({label}:{label:string}) {
  const [display, setDisplay] = useState<{shortcutActive:boolean; opacity:number; alwaysOnTop?:boolean} | null>(null);
  const [failed, setFailed] = useState(false);
  const adjust = (value:100|90|80|null,top?:boolean) => {
    window.tftgg?.guideDisplay?.(value,top).then(result => {setDisplay(result); setFailed(false);}).catch(() => setFailed(true));
  };
  useEffect(() => { adjust(null); }, []);
  return <>
    <header className="guide-header"><Brand />{display ?
      <div className="guide-window-tools">
        <span>{display.shortcutActive ? '접기 · Ctrl Shift G' : '창 최소화로 접기'}</span>
        {display.alwaysOnTop!==undefined && <button aria-pressed={display.alwaysOnTop}
          onClick={()=>adjust(null,!display.alwaysOnTop)}>항상 위 {display.alwaysOnTop?'켬':'끔'}</button>}
        <button title="창 불투명도 변경" aria-label={'창 불투명도 ' + display.opacity + '%'}
          onClick={() => adjust(display.opacity > 95 ? 90 : display.opacity > 85 ? 80 : 100)}>{display.opacity}%</button>
      </div> : <span className="tiny-label">{label}</span>}</header>
    {failed && <p role="alert">창 설정을 변경할 수 없어요.</p>}
  </>;
}

function StarterWindow() {
  const params = new URLSearchParams(window.location.search);
  const level = Number(params.get('level'));
  return <div className="starter-window">
    <GuideHeader label={`세트 ${starterSet} · 덱 공략`}/>
    <GuideLibrary initialLevel={level} startFocused={params.get('match')==='1'} initialBuild={params.get('build') ?? undefined}
      initialRound={params.get('round') ?? undefined}
      initialPreview={params.has('preview')?Number(params.get('preview')):undefined}/>
  </div>;
}

function GuideView() {
  const [catalog, setCatalog] = useState<Catalog | null>(null); const [deck, setDeck] = useState<DeckInput | null>(null);
  const [starter, setStarter] = useState(false);
  const [error, setError] = useState(''); const [selectedId, setSelectedId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const bridge = window.tftgg;
        const [snapshot, bundledCatalog] = bridge
          ? await Promise.all([bridge.getGuideDeck(), bridge.getGuideCatalog()])
          : [JSON.parse(localStorage.getItem('tftgg.guide-snapshot') || 'null'), null];
        if (!snapshot) throw new Error('선택한 덱이 없습니다. 덱 편집 화면에서 공략 창을 열어 주세요.');
        const safe = validateDeck(snapshot, bundledCatalog ?? undefined);
        if (!active) return;
        setDeck(safe);
        if (bundledCatalog) {
          setStarter(true);
          setCatalog(bundledCatalog);
          return;
        }
        const data = await fetchCatalog(safe.releaseId);
        if (active) setCatalog(data);
      } catch (error) { if (active) setError(errorMessage(error)); }
    })();
    return () => { active = false; };
  }, []);
  const champions = useMemo(() => new Map(catalog?.champions.map(entry => [entry.id, entry]) || []), [catalog]);
  const items = useMemo(() => new Map(catalog?.items.map(entry => [entry.id, entry]) || []), [catalog]);
  const selected = deck?.units.find(unit => unit.instanceId === selectedId);
  if (starter) return <StarterWindow />;
  return <main className="guide-view"><GuideHeader label="공략"/>{error && <div className="error-box" role="alert">{error}</div>}
    {deck ? <><div className="guide-title"><h1>{deck.name}</h1><span>기물 {deck.units.length}</span></div><PlannerCodeInGuide />
      <Board units={deck.units} champions={champions} items={items} selectedId={selectedId} onCell={cell => setSelectedId(deck.units.find(unit => unit.cell === cell)?.instanceId || null)} readonly />
      <div className="guide-units">{deck.units.map(unit => {
        const champion = champions.get(unit.characterId);
        const details = `${unit.starLevel}성 · ${unit.itemIds.length}장비${unit.cell === null ? ' · 준비 영역' : ''}`;
        return <button type="button" key={unit.instanceId} className={`guide-unit ${selectedId === unit.instanceId ? 'active' : ''}`}
          aria-pressed={selectedId === unit.instanceId} onClick={() => setSelectedId(unit.instanceId)}>
          <Portrait entry={champion} fallback={unit.characterId} /><span>{champion?.name || unit.characterId}<small>{details}</small></span>
        </button>;
      })}</div>
      {catalog && selected && <UnitEditor catalog={catalog} unit={selected} onPatch={() => {}} onRemove={() => {}} onAddBench={() => {}} onCancel={() => {}} readonly />}
      {deck.notes && <section className="guide-notes"><h2>메모</h2><p>{deck.notes}</p></section>}</> : !error && <p className="loading-line" role="status">공략 불러오는 중…</p>}
  </main>;
}

export default function App() {
  const query = new URLSearchParams(window.location.search);
  const isGuide = query.get('guide') === '1';
  if (isGuide && !window.tftgg && query.get('starter') === '1') return <StarterWindow />;
  return isGuide ? <GuideView /> : <Workspace />;
}

function Workspace() {
  const history = useDraftHistory(); const draft = history.value;
  const [view, setView] = useState<View>(() => new URLSearchParams(location.search).get('review') === '1' ? 'review' : 'beginner'); const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [currentCatalog, setCurrentCatalog] = useState<Catalog | null>(null);
  // Draft recovery, imports and pending confirmation dialogs can also appear outside the builder.
  const builderAccess=useStudyAccess(true,view);
  const accessRef=useRef(builderAccess); accessRef.current=builderAccess;
  const [recommend,setRecommend] = useState(false);
  const [startFocused,setStartFocused] = useState(true);
  const [conditions,setConditions] = useState<PivotDraft>();
  const [lesson,setLesson]=useState<Lesson>();
  const [labSession,newLab]=useState(0);
  const [journalVisited,setJournalVisited]=useState(false);
  const [guideSession,restartGuide]=useState(0);
  const closeDetail = useRef<(() => void) | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState(''); const [connectionVersion, setConnectionVersion] = useState(0);
  const [pendingChampionId, setPendingChampionId] = useState<string | null>(null); const [selectedId, setSelectedId] = useState<string | null>(null);
  const [championSearch, setChampionSearch] = useState(''); const [cost, setCost] = useState<number | 'all'>('all');
  const [saved, updateSaved] = useState<Deck | null>(null); const [baseline, setBaseline] = useState(deckSignature(emptyDeck()));
  const savedRef = useRef<Deck | null>(null);
  function setSaved(next: Deck | null) {
    savedRef.current = next;
    updateSaved(next);
  }
  const [readonly, setReadonly] = useState(false); const [saving, setSaving] = useState(false); const [conflict, setConflict] = useState(false);
  type DialogState={dialog:Dialog;text:string;error:string};
  const [dialogs,setDialogs]=useState<Partial<Record<View,DialogState>>>({});
  const {dialog,text:dialogText,error:dialogError}=dialogs[view] ?? {dialog:null,text:'',error:''};
  function updateDialog(patch:Partial<DialogState>) {
    setDialogs(old=>({...old,[view]:{dialog:null,text:'',error:'',...old[view],...patch}}));
  }
  const setDialog=(next:Dialog)=>updateDialog({dialog:next});
  const setDialogText=(text:string)=>updateDialog({text});
  const setDialogError=(error:string)=>updateDialog({error});
  const [dialogPending, setDialogBusy] = useState(false); const [notice, setNotice] = useState(''); const [listRefresh, setListRefresh] = useState(0);
  const [opening, setOpening] = useState(false); const openingRequest = useRef(0);
  const dialogBusy = dialogPending || opening;
  const [headerSearch, setHeaderSearch] = useState(''); const [toolsOpen, setToolsOpen] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false); const [submittedSearch, setSubmittedSearch] = useState('');
  const boardSection = useRef<HTMLElement>(null); const catalogSection = useRef<HTMLElement>(null);
  const dirty = !readonly && deckSignature(draft) !== baseline;
  const dirtyRef = useRef(dirty); dirtyRef.current = dirty;
  const savingRef = useRef(saving); savingRef.current = saving;
  const persistence = useDraftPersistence(draft, dirty, readonly, connectionVersion);

  useEffect(() => { window.scrollTo(0, 0); }, [view]);

  const needsCatalog = !['beginner','review','journal','lab'].includes(view) || Boolean(currentCatalog) || connectionVersion > 0;
  useEffect(() => {
    if (!needsCatalog) return;
    let active = true; setCatalogLoading(true); setCatalogError('');
    fetchCatalog().then(async value => {
      if (!active) return;
      setCurrentCatalog(value);
      const releaseId = history.current.current.releaseId;
      const matching = releaseId && releaseId !== value.releaseId ? await fetchCatalog(releaseId) : value;
      if (!active) return;
      setCatalog(matching);
      if (!history.current.current.releaseId) {
        const next = { ...history.current.current, releaseId: value.releaseId };
        history.replace(next); setBaseline(deckSignature(emptyDeck(value.releaseId)));
      }
    }).catch(error => {
      if (!active) return;
      const draft=history.current.current;
      const compatible=!draft.releaseId || draft.releaseId===bundledCatalog.releaseId;
      setCatalog(compatible ? bundledCatalog : null);
      if (!draft.releaseId) {
        history.replace({...draft,releaseId:bundledCatalog.releaseId});
        setBaseline(deckSignature(emptyDeck(bundledCatalog.releaseId)));
      }
      setCatalogError(errorMessage(error));
    })
      .finally(() => { if (active) setCatalogLoading(false); });
    return () => { active = false; };
  }, [connectionVersion, needsCatalog]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 4800); return () => clearTimeout(timer); }, [notice]);
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (dialog || view !== 'builder' || builderAccess!=='ready') return;
      if (event.key === 'Escape') { setPendingChampionId(null); setSelectedId(null); }
      const editable = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement;
      const boardFocused = event.target instanceof HTMLElement && Boolean(event.target.closest('.battlefield-scroll'));
      if (!editable && !readonly && boardFocused && selectedId && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        const unit = history.current.current.units.find(unit => unit.instanceId === selectedId);
        if (unit?.cell != null) {
          const row = Math.floor(unit.cell / 7); const col = unit.cell % 7;
          const nextRow = row + (event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0);
          const nextCol = col + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0);
          event.preventDefault(); if (nextRow >= 0 && nextRow < 4 && nextCol >= 0 && nextCol < 7) moveUnit(selectedId, nextRow * 7 + nextCol);
        }
      }
      if (!editable && !readonly && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault(); if (event.shiftKey) history.redo(); else history.undo();
      }
    }
    window.addEventListener('keydown', keydown); return () => window.removeEventListener('keydown', keydown);
  }, [dialog, view, builderAccess, readonly, history.version, selectedId]);

  useEffect(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !active.closest('.battlefield-scroll')) return;
    const unit = draft.units.find(unit => unit.instanceId === selectedId);
    if (unit?.cell != null) boardSection.current?.querySelector<HTMLButtonElement>(`[data-cell="${unit.cell}"]`)?.focus();
  }, [history.version, selectedId]);
  const champions = useMemo(() => new Map(catalog?.champions.map(entry => [entry.id, entry]) || []), [catalog]);
  const items = useMemo(() => new Map(catalog?.items.map(entry => [entry.id, entry]) || []), [catalog]);
  const displayedChampions = useMemo(() => [...(catalog?.champions || [])]
    .filter(entry => (cost === 'all' || entry.cost === cost) && `${entry.name} ${entry.id}`.toLocaleLowerCase().includes(championSearch.toLocaleLowerCase()))
    .sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99) || a.name.localeCompare(b.name, 'ko')), [catalog, cost, championSearch]);
  const costs = useMemo(() => [...new Set(catalog?.champions.flatMap(entry => entry.cost === null ? [] : [entry.cost]) || [])].sort((a, b) => a - b), [catalog]);
  const selectedUnit = draft.units.find(unit => unit.instanceId === selectedId);
  const prepared = draft.units.filter(unit => unit.cell === null);
  const pendingName = pendingChampionId ? champions.get(pendingChampionId)?.name || pendingChampionId : undefined;
  const canEdit = Boolean(catalog) && !readonly;
  const onBoard = draft.units.filter(unit => unit.cell !== null).length;

  function notify(message: string) { setNotice(message); }
  function showDialog(next: Dialog) { updateDialog({dialog:next,text:'',error:''}); }
  function closeDialog() {
    if (dialog?.type === 'import' || dialog?.type === 'share-input') { openingRequest.current++; setOpening(false); }
    updateDialog({dialog:null,text:'',error:''});
  }
  function enterReplacedDeck() {
    // Confirmations can be suspended by game detection in a different tab.
    // Their callbacks refer to the old deck. Keep unrelated text drafts only.
    setDialogs(old=>Object.fromEntries(Object.entries(old).filter(([tab,state])=>
      tab!==view && (state.dialog?.type==='import' || state.dialog?.type==='share-input'))));
    resetSelection();
    setView('builder');
  }
  function resetSelection() { setSelectedId(null); setPendingChampionId(null); }
  function goToPanel(panel: HTMLElement | null) {
    if (!panel) return;
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }
  function confirmReplace(action: () => void) {
    if (accessRef.current!=='ready') { notify('게임 종료를 확인한 뒤 덱을 열어 주세요.'); return; }
    if (savingRef.current) { notify('저장이 끝난 뒤 다시 시도해 주세요.'); return; }
    if (dirtyRef.current) showDialog({ type: 'confirm', title: '작성 중인 덱을 바꿀까요?', description: '아직 저장하지 않은 변경 내용이 있어요. 계속하면 현재 입력을 다른 덱으로 바꿉니다. 필요한 내용은 먼저 저장하거나 JSON으로 내보내 주세요.', action });
    else action();
  }
  async function load(next: DeckInput, stored: Deck | null = null, shared = false, matchingCatalog?: Catalog, startedRequestId?: number) {
    const requestId = startedRequestId ?? ++openingRequest.current;
    if (requestId !== openingRequest.current) return;
    setOpening(true);
    try {
      const snapshot = deckInput(next);
      const matching = matchingCatalog?.releaseId === snapshot.releaseId ? matchingCatalog
        : catalog?.releaseId === snapshot.releaseId ? catalog : await fetchCatalog(snapshot.releaseId);
      validateDeck(snapshot, matching);
      if (requestId !== openingRequest.current) return;
      confirmReplace(() => {
        if (requestId !== openingRequest.current) return;
        setCatalog(matching); history.replace(snapshot); persistence.adoptOrigin(); setSaved(stored); setReadonly(shared); setConflict(false);
        setBaseline(deckSignature(stored || shared ? snapshot : emptyDeck(snapshot.releaseId))); enterReplacedDeck();
      });
    } finally { if (requestId === openingRequest.current) setOpening(false); }
  }
  function createNew() {
    if (saving || opening) return;
    const requestId = ++openingRequest.current; setOpening(true);
    void (catalog===bundledCatalog ? Promise.resolve(bundledCatalog) : fetchCatalog()).then(value => {
      if (requestId !== openingRequest.current) return;
      if (value!==bundledCatalog) setCurrentCatalog(value);
      confirmReplace(() => {
        if (requestId !== openingRequest.current) return;
        const next = emptyDeck(value.releaseId); setCatalog(value); history.replace(next); persistence.adoptOrigin(); setSaved(null); setReadonly(false);
        setConflict(false); setBaseline(deckSignature(next)); enterReplacedDeck();
      });
    }).catch(error => { if (requestId === openingRequest.current) notify(errorMessage(error)); })
      .finally(() => { if (requestId === openingRequest.current) setOpening(false); });
  }
  function patchUnit(patch: Partial<DeckUnit>) {
    if (!canEdit || !selectedUnit) return;
    history.update({ ...draft, units: draft.units.map(unit => unit.instanceId === selectedId ? { ...unit, ...patch } : unit) });
  }
  function moveUnit(id: string, cell: number) {
    if (!canEdit) return;
    history.update(moveDeckUnit(history.current.current, id, cell)); setSelectedId(id); setPendingChampionId(null);
  }
  function duplicateSelected() {
    if (!canEdit || !selectedId) return;
    try { const next = duplicateDeckUnit(history.current.current, selectedId); history.update(next); setSelectedId(next.units.at(-1)?.instanceId || null); notify('별·장비를 포함한 기물을 준비 영역에 복제했어요.'); }
    catch (error) { notify(errorMessage(error)); }
  }
  function addUnit(cell: number | null) {
    if (!canEdit || !pendingChampionId) return;
    if (draft.units.length >= MAX_UNITS) { notify(`준비 영역을 포함해 기물 ${MAX_UNITS}개까지 저장할 수 있어요.`); return; }
    const unit = newUnit(pendingChampionId, cell); history.update({ ...draft, units: [...draft.units, unit] });
    setSelectedId(unit.instanceId); setPendingChampionId(null);
  }
  function chooseCell(cell: number) {
    const occupant = draft.units.find(unit => unit.cell === cell);
    if (readonly) { if (occupant) setSelectedId(occupant.instanceId); return; }
    if (pendingChampionId) { if (occupant) { notify('빈칸을 선택해 주세요. 놓인 기물은 그대로 유지됩니다.'); return; } addUnit(cell); }
    else if (occupant) { setSelectedId(occupant.instanceId); setPendingChampionId(null); }
    else if (selectedUnit && canEdit) patchUnit({ cell });
    else notify('기물 목록에서 놓을 기물을 먼저 선택해 주세요.');
  }
  async function save(asNew = false) {
    if (!catalog || readonly || saving || opening) return;
    if (catalog===bundledCatalog) {
      if (!draft.name.trim()) return notify('저장할 덱 이름을 입력해 주세요.');
      showDialog({type:'export'});
      return;
    }
    setSaving(true);
    const snapshot = deckInput(history.current.current);
    try {
      validateDeck(snapshot, catalog);
      const savedOrigin = await getApiBaseUrl();
      const result = await api<Deck>(saved && !asNew ? 'PUT' : 'POST', saved && !asNew ? `/api/v1/decks/${encodeURIComponent(saved.id)}` : '/api/v1/decks', saved && !asNew ? { ...snapshot, revision: saved.revision } : snapshot);
      setSaved(result); setBaseline(deckSignature(result)); setConflict(false); setListRefresh(value => value + 1);
      if (deckSignature(history.current.current) === deckSignature(snapshot)) history.replace(deckInput(result));
      persistence.adoptOrigin();
      void persistence.saved(savedOrigin).catch(error => notify(`서버 저장은 완료됐지만 초안 정리를 확인하지 못했어요. ${errorMessage(error)}`));
      notify('덱을 서버에 저장했어요.');
    } catch (error) { if (error instanceof ApiError && error.status === 409) { setConflict(true); notify('서버에 더 새로운 덱이 있어요. 입력은 그대로 보존했습니다.'); } else notify(errorMessage(error)); }
    finally { setSaving(false); }
  }
  async function openStored(deck: Deck) {
    if (savingRef.current) { notify('저장이 끝난 뒤 다시 시도해 주세요.'); return; }
    const requestId = ++openingRequest.current; setOpening(true);
    try {
      const latest = await api<Deck>('GET', `/api/v1/decks/${encodeURIComponent(deck.id)}`);
      if (requestId === openingRequest.current) await load(latest, latest, false, undefined, requestId);
    } catch (error) { if (requestId === openingRequest.current) notify(errorMessage(error)); }
    finally { if (requestId === openingRequest.current) setOpening(false); }
  }
  function useComposition(composition: Composition) {
    if (!currentCatalog) return;
    if (composition.setNumber !== currentCatalog.setNumber || composition.unitIds.some(id => !currentCatalog.champions.some(entry => entry.id === id))) { notify('현재 카탈로그와 다른 세트이거나 확인되지 않은 기물이 있어 가져오지 않았어요.'); return; }
    void load(compositionDeck(composition, currentCatalog.releaseId), null, false, currentCatalog).catch(error => notify(errorMessage(error)));
  }
  async function share() {
    if (!saved || dirty || dialogBusy || saving) { notify('현재 덱을 먼저 저장한 뒤 공유해 주세요.'); return; }
    setDialog(null); setDialogBusy(true);
    try {
      const result = await api<{ shareId: string; shareCode: string }>('POST', `/api/v1/decks/${encodeURIComponent(saved.id)}/share`);
      // Only the exact saved revision that initiated sharing may show its code.
      if (savedRef.current!==saved) {
        notify('이전에 요청한 덱이 공유됐어요. 해당 덱에서 공유를 종료할 수 있어요.');
        return;
      }
      showDialog({ type: 'share-result', code: result.shareCode });
    } catch (error) { notify(errorMessage(error)); } finally { setDialogBusy(false); }
  }
  async function importShared() {
    const id = dialogText.trim().replace(/^TFTGG:/i, '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) { setDialogError('TFTGG:로 시작하는 공유 코드 또는 공유 ID를 입력해 주세요.'); return; }
    const requestId = ++openingRequest.current;
    setDialogBusy(true); setDialogError(''); setOpening(true);
    try { const result = await api<Deck>('GET', `/api/v1/shared-decks/${encodeURIComponent(id)}`); if (requestId === openingRequest.current) await load(result, null, true, undefined, requestId); }
    catch (error) { if (requestId === openingRequest.current) setDialogError(errorMessage(error)); }
    finally { setDialogBusy(false); if (requestId === openingRequest.current) setOpening(false); }
  }
  async function openStarterGuide(level: GuideRequest) {
    try {
      if (window.tftgg) await window.tftgg.openStarterGuide(level);
      else {
        const request=typeof level!=='object' ? (level==='match'?'2&match=1':level) :
          'build' in level ? `${level.level}&build=${encodeURIComponent(level.build)}${level.round?`&round=${encodeURIComponent(level.round)}`:''}` :
            `2&match=1&preview=${level.matchStage}`;
        const url = `${window.location.pathname}?guide=1&starter=1&level=${request}`;
        if (!window.open(url, '_blank', 'width=460,height=820')) throw new Error('브라우저의 팝업 차단을 확인해 주세요.');
      }
    } catch (error) { notify(errorMessage(error)); }
  }

  async function openGuide() {
    try {
      const snapshot = deckInput(draft); validateDeck(snapshot);
      if (window.tftgg) await window.tftgg.openGuide({ deck: snapshot });
      else { localStorage.setItem('tftgg.guide-snapshot', JSON.stringify(snapshot)); const popup = window.open(`${window.location.pathname}?guide=1`, '_blank', 'width=750,height=880'); if (!popup) throw new Error('브라우저의 팝업 차단을 확인해 주세요.'); }
    } catch (error) { notify(errorMessage(error)); }
  }
  async function removeSaved() {
    if (!saved || savingRef.current) return;
    const beforeDelete = deckSignature(history.current.current);
    setDialog(null); setSaving(true); savingRef.current = true;
    try {
      await api('DELETE', `/api/v1/decks/${encodeURIComponent(saved.id)}`);
      const next = emptyDeck(catalog?.releaseId || '');
      if (deckSignature(history.current.current) === beforeDelete) { history.replace(next); resetSelection(); }
      setBaseline(deckSignature(next)); setSaved(null); setReadonly(false); setListRefresh(value => value + 1);
      notify('내 덱을 삭제하고 관련 공유를 종료했어요. 삭제 중 새로 작성한 내용은 새 덱으로 유지합니다.');
    }
    catch (error) { notify(errorMessage(error)); }
    finally { setSaving(false); savingRef.current = false; }
  }
  async function restoreDraft() {
    const recovery = persistence.recovery; if (!recovery || saving || opening) return;
    const requestId = ++openingRequest.current; setOpening(true);
    try {
      const matching = catalog?.releaseId === recovery.deck.releaseId ? catalog : await fetchCatalog(recovery.deck.releaseId);
      const value = validateDraftDeck(recovery.deck, matching);
      if (requestId !== openingRequest.current) return;
      confirmReplace(() => {
        if (requestId !== openingRequest.current) return;
        setCatalog(matching); history.replace(value); setSaved(null); setReadonly(false); setConflict(false);
        setBaseline(deckSignature(emptyDeck(value.releaseId))); persistence.recovered(); enterReplacedDeck();
        notify('기기 초안을 새 미저장 덱으로 복구했어요.');
      });
    } catch (error) { if (requestId === openingRequest.current) notify(errorMessage(error)); }
    finally { if (requestId === openingRequest.current) setOpening(false); }
  }
  function discardDraft() {
    showDialog({ type: 'confirm', title: '이 기기 초안을 지울까요?', description: '현재 서버 주소에 보관된 복구용 초안만 지웁니다. 현재 입력과 서버 덱은 유지합니다. 계속 편집하면 새 초안을 다시 보관해요.', destructive: true,
      action: () => { setDialog(null); void persistence.discard().then(() => notify('이 기기의 초안을 지웠어요.')).catch(error => notify(errorMessage(error))); } });
  }
  async function endShares() {
    if (!saved || dialogBusy || saving) return;
    setDialog(null); setDialogBusy(true);
    try { await api('DELETE', `/api/v1/decks/${encodeURIComponent(saved.id)}/shares`); notify('이 덱의 모든 공유를 종료했어요. 이전 코드는 더 이상 열리지 않습니다.'); }
    catch (error) { notify(errorMessage(error)); } finally { setDialogBusy(false); }
  }

  return <div className="app-shell">
    <header className="app-header">
      <button className="home-brand" aria-label="AI 덱 추천 홈" onClick={()=>{
        setQuickSearchOpen(false);setRecommend(false);setStartFocused(true);returnToRecommendations();
        restartGuide(n=>n+1);setView('beginner');window.scrollTo(0,0);
      }}><Brand /></button>
      <nav className="main-navigation" aria-label="주 메뉴">
        {([{ id: 'beginner', icon: 'note', label: '메타 덱' }, { id: 'recommend', icon: 'search', label: '맞춤 추천' }, { id: 'builder', icon: 'board', label: '팀 빌더' }] as const).map(item => (
          <button key={item.id} className="nav-button" aria-current={(view==='beginner' && recommend ? 'recommend' : view) === item.id ? 'page' : undefined} onClick={() => {
            setQuickSearchOpen(false);
            if (item.id==='builder') return setView('builder');
            if (view==='lab' && lesson) restartGuide(session=>session+1);
            closeDetail.current?.();
            setStartFocused(false);
            setRecommend(item.id==='recommend');
            setView('beginner');
            window.scrollTo(0,0);
          }}>
            <Icon name={item.icon} size={17} />{item.label}
          </button>
        ))}
        <details className="extra-navigation" onBlur={event=>{
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open=false;
        }} onKeyDown={event=>{
          if (event.key === 'Escape') {
            event.currentTarget.open=false;
            event.currentTarget.querySelector('summary')?.focus();
          }
        }}>
          <summary className="nav-button" aria-current={['review','catalog','observed','decks','practice','journal','lab'].includes(view) ? 'page':undefined}>
            더보기<Icon name="chevron" size={15}/>
          </summary>
          <div>
            {([{id:'decks',icon:'folder',label:'내 덱'},{id:'observed',icon:'search',label:'덱 탐색'},{id:'lab',icon:'board',label:'상황 연습'},{id:'practice',icon:'board',label:'내 기물로 덱 연습'},{id:'journal',icon:'note',label:'전적과 복기'},{id:'review',icon:'undo',label:'복기'},{id:'catalog',icon:'book',label:'도감'}] as const).map(item=>
              <button key={item.id} aria-current={view===item.id?'page':undefined} onClick={event=>{
                const menu=event.currentTarget.closest('details')!;
                menu.open=false;
                menu.querySelector('summary')?.focus();
                if (item.id==='lab' && !labSession) newLab(1);
                if (item.id==='journal') setJournalVisited(true);
                setQuickSearchOpen(false); setView(item.id); window.scrollTo(0,0);
              }}><Icon name={item.icon} size={16}/>{item.label}</button>)}
          </div>
        </details>
      </nav>
      <div className="header-tools">
        {(view === 'beginner' || currentCatalog) && <span className="set-pill">세트 {view === 'beginner' ? starterSet : currentCatalog?.setNumber}</span>}
          {view !== 'observed' && view !== 'beginner' && <button className="icon-button" aria-label="덱 검색 열기" title="덱 검색" aria-expanded={quickSearchOpen} onClick={() => setQuickSearchOpen(value => !value)}><Icon name="search" /></button>}
          {view !== 'beginner' && <button className="icon-button" disabled={builderAccess!=='ready'} aria-label="공유 덱 열기" title="공유 덱 열기" onClick={() => showDialog({ type: 'share-input' })}><Icon name="upload" size={18} /></button>}
        <button className="icon-button" aria-label="설정" title="설정" aria-current={view === 'settings' ? 'page' : undefined} onClick={() => { setQuickSearchOpen(false); setView('settings'); }}><Icon name="settings" /></button>
      </div>
      {view !== 'observed' && quickSearchOpen && <form className="header-search" role="search" onSubmit={event => { event.preventDefault(); setSubmittedSearch(headerSearch.trim()); setQuickSearchOpen(false); setView('observed'); }}>
        <label className="search-input"><Icon name="search" size={16} /><input aria-label="기물로 덱 탐색" autoFocus maxLength={100} placeholder="기물 이름으로 덱 찾기" type="search" value={headerSearch} onChange={event => setHeaderSearch(event.target.value)} /></label>
        <button type="submit" className="button">검색</button>
      </form>}
    </header>
    <div className="workspace">
      {builderAccess==='ready' && (persistence.recovery || persistence.error || persistence.scopeMismatch) && <div className="draft-recovery-bar"><div><b>{persistence.error ? '초안을 안전하게 확인하지 못했어요' : persistence.scopeMismatch ? '다른 서버에서 작성한 입력을 유지하고 있어요' : '복구할 기기 초안이 있어요'}</b><p>{persistence.error || (persistence.scopeMismatch ? '현재 입력은 자동으로 다른 서버 주소에 보관하지 않습니다. 새 덱으로 시작하거나 직접 서버에 저장할 수 있어요.' : `${displayDate(persistence.recovery?.savedAt)} · 서버 저장에 성공하거나 직접 버릴 때까지 이 기기에 보관합니다.`)}</p></div><div className="button-row">{persistence.recovery && <button className="button" disabled={opening || saving} onClick={() => void restoreDraft()}>초안 복구</button>}<button className="button ghost" disabled={!persistence.origin || opening || saving} onClick={discardDraft}>초안 버리기</button></div></div>}
      {journalVisited && <Activity mode={view==='journal'?'visible':'hidden'}>
        <StudyContent access={builderAccess}>
          <Suspense fallback={<p className="loading-line" role="status">복기 기록을 여는 중…</p>}>
            <ReplayStudio/>
          </Suspense>
        </StudyContent>
      </Activity>}
      {view==='review' && <StudyContent access={builderAccess}>
        <Suspense fallback={<p className="loading-line" role="status">연습 자료를 여는 중…</p>}>
          <ReviewView/>
        </Suspense>
      </StudyContent>}
      {!!labSession && <Activity mode={view==='lab'?'visible':'hidden'}>
        <StudyContent access={builderAccess}>
          <Suspense fallback={<p className="loading-line" role="status">연습 자료를 여는 중…</p>}>
            <CoachingLab key={labSession} lesson={lesson} draft={draft} onReturn={lesson?()=>setView('beginner'):undefined}/>
          </Suspense>
        </StudyContent>
      </Activity>}
      {(view==='beginner' || (view==='lab' && lesson)) && <Activity mode={view==='beginner'?'visible':'hidden'} key={guideSession}>
        <GuideLibrary onPopout={openStarterGuide} recommend={recommend} startFocused={startFocused}
        onPracticeLevel={lesson=>{newLab(n=>n+1);setLesson(lesson);setView('lab');window.scrollTo(0,0);}}
        closeDetail={closeDetail} conditions={conditions} onConditions={setConditions}
        onEdit={deck=>void load(deck,null,false,currentCatalog?.releaseId===deck.releaseId ? currentCatalog : bundledCatalog)
          .catch(error=>notify(errorMessage(error)))}/>
      </Activity>}
      {view === 'builder' && <StudyContent access={builderAccess}><main className="builder-page">
        <div className="builder-heading"><div className="deck-title-block"><label className="sr-only" htmlFor="deck-name">덱 이름</label><input id="deck-name" className="deck-name" placeholder="새로운 덱" maxLength={120} value={draft.name} readOnly={readonly} onChange={event => history.update({ ...draft, name: event.target.value })} /><div className="deck-status"><span className={`status-pill ${readonly ? 'neutral' : dirty ? 'caution' : saved ? 'success' : 'neutral'}`}>{readonly ? '공유 덱 · 읽기 전용' : saving ? '저장 중…' : dirty ? '저장하지 않은 변경' : saved ? '서버에 저장됨' : '새 덱'}</span>{saved && <span className="muted small">수정 {displayDate(saved.updatedAt)}</span>}</div></div>
<div className={`builder-tools ${toolsOpen ? 'open' : ''}`}><button className="button mobile-tools-toggle" aria-expanded={toolsOpen} aria-controls="builder-command-bar" onClick={() => setToolsOpen(value => !value)}><Icon name="undo" size={17} />덱 도구<Icon name="chevron" size={15} /></button><div id="builder-command-bar" className="builder-toolbar"><div className="toolbar-group"><button className="icon-button" title="실행 취소 (Ctrl+Z)" aria-label="실행 취소" disabled={!history.canUndo || readonly} onClick={() => { history.undo(); resetSelection(); }}><Icon name="undo" /></button><button className="icon-button" title="다시 실행 (Ctrl+Shift+Z)" aria-label="다시 실행" disabled={!history.canRedo || readonly} onClick={() => { history.redo(); resetSelection(); }}><Icon name="redo" /></button><span className="toolbar-divider" /><button className="button ghost compact" disabled={saving || opening} onClick={createNew}><Icon name="plus" size={16} />새 덱</button></div><div className="toolbar-group"><button className="button ghost compact" disabled={saving || opening} onClick={() => showDialog({ type: 'import' })}><Icon name="upload" size={16} />가져오기</button><button className="button ghost compact" disabled={!draft.releaseId || !draft.name.trim()} onClick={() => showDialog({ type: 'export' })}><Icon name="download" size={16} />내보내기</button><button className="button ghost compact" disabled={!saved || dirty || dialogBusy || readonly || saving} onClick={() => showDialog({ type: 'confirm', title: '이 덱을 공유할까요?', description: '메모를 포함한 현재 저장본을 읽기 전용으로 공개합니다. 공유 코드를 가진 사람은 누구나 볼 수 있어요. 원본 수정은 공유본을 바꾸지 않으며, 공유 종료 또는 원본 삭제 전까지 유지됩니다.', action: () => void share() })}><Icon name="share" size={16} />공유</button></div></div></div>          <div className="primary-actions">{readonly ? <button className="button primary" onClick={() => { const snapshot = deckInput(draft); setReadonly(false); setSaved(null); setBaseline(deckSignature(emptyDeck(snapshot.releaseId))); notify('내 덱으로 복사했어요. 편집 후 저장해 주세요.'); }}>복사해 편집<Icon name="copy" /></button> : <button className="button primary" disabled={!catalog || saving} onClick={() => void save()}><Icon name="check" />{saving ? '저장 중…' : '덱 저장'}</button>}<button className="button" disabled={!draft.units.length || !draft.name.trim()} onClick={() => void openGuide()}><Icon name="external" />공략 창 열기</button><GamePreparation deck={draft} /></div></div>

        {opening && <p className="loading-line" role="status">덱 버전에 맞는 카탈로그를 확인하는 중… 현재 입력은 유지됩니다.</p>}
        {conflict && <div className="conflict-box" role="alert"><div><b>서버에 더 새로운 버전이 있어요.</b><p>작성 내용은 유지했습니다. 다른 덱으로 저장하거나 서버 내용을 불러오세요.</p></div><div><button className="button" disabled={saving} onClick={() => void save(true)}>새 덱으로 저장</button><button className="button ghost" disabled={saving || !saved} onClick={() => { if (saved) void openStored(saved); }}>서버 버전 확인</button></div></div>}
        {catalog===bundledCatalog && !catalogLoading ? <div className="inline-note caution" role="status">
          기본 자료로 편집 중이에요. 서버 저장 대신 JSON으로 내보낼 수 있어요.
          <button className="button compact" onClick={()=>setConnectionVersion(value=>value+1)}>다시 연결</button>
        </div> : catalogError && <div className="error-box" role="alert"><h2>카탈로그를 불러오지 못했어요</h2><p>{catalogError}</p><div className="button-row"><button className="button" onClick={() => setConnectionVersion(value => value + 1)}><Icon name="refresh" />다시 연결</button><button className="button ghost" onClick={() => setView('settings')}>서버 설정</button></div></div>}
        {catalogLoading && <div className="catalog-loading" role="status"><span className="spinner" /><p>기물과 장비 카탈로그를 불러오는 중…</p></div>}
        {catalog && !catalogLoading && <>
          {currentCatalog && catalog.releaseId !== currentCatalog.releaseId && <p className="inline-note caution"><Icon name="info" />이전 버전의 기물·장비 카탈로그로 편집 중이에요. 새 덱은 현재 버전으로 시작합니다. 원래 구성은 그대로 보존해요.</p>}
          <div className="builder-grid">
          <div className="board-column"><section ref={boardSection} tabIndex={-1} className="panel board-panel" aria-label="배치 보드">
            <header className="panel-title">
              <div><h2>배치 보드</h2>{pendingName && <p>{pendingName} · 빈칸에 배치</p>}</div>
              <div className="board-header-actions"><button className="button compact mobile-catalog-jump" disabled={readonly} onClick={() => goToPanel(catalogSection.current)}><Icon name="plus" size={15} />기물 선택</button><span className="board-count"><b>{onBoard}</b> / 28칸</span></div>
            </header>
            <Board units={draft.units} champions={champions} items={items} selectedId={selectedId} pendingName={pendingName} onCell={chooseCell} onMove={moveUnit} readonly={readonly} />
            <div className="board-footer">
              <button className="button ghost compact" disabled={!prepared.length || onBoard >= 28 || readonly || saving} onClick={() => {
                const result = fillEmptyCells(draft);
                history.update(result.deck);
                if (result.remaining) notify(`${result.remaining}개 기물은 준비 영역에 남았어요.`);
              }}><Icon name="board" size={16} />빈칸에 배치</button>
              <button className="button ghost compact" disabled={!draft.units.length || readonly || saving} onClick={() => history.update(mirrorDeck(draft))}><Icon name="mirror" size={16} />좌우 반전</button>
              <button className="button ghost compact danger-text" disabled={!draft.units.length || readonly || saving} onClick={() => showDialog({ type: 'confirm', title: '기물을 모두 지울까요?', description: '배치와 준비 영역의 기물·별·장비가 지워집니다. 실행 취소로 되돌릴 수 있어요.', destructive: true, action: () => { history.update({ ...draft, units: [] }); resetSelection(); setDialog(null); } })}><Icon name="trash" size={16} />기물 초기화</button>
            </div>
          </section>
          <section className="panel bench-panel">
            <header className="panel-title"><h2>준비 영역 <span className="muted">{prepared.length}</span></h2>{pendingChampionId && !readonly && <button className="button ghost compact" onClick={() => addUnit(null)}><Icon name="plus" size={15} />여기에 추가</button>}</header>
            {prepared.length > 0 && <div className="bench-units">{prepared.map(unit => <button key={unit.instanceId} className={`bench-unit ${selectedId === unit.instanceId ? 'active' : ''}`} aria-pressed={selectedId === unit.instanceId} onClick={() => { setSelectedId(unit.instanceId); setPendingChampionId(null); }}>
              <Portrait entry={champions.get(unit.characterId)} fallback={unit.characterId} />
              <span>{champions.get(unit.characterId)?.name || unit.characterId}<small>{unit.starLevel}성{unit.itemIds.length > 0 && ` · 장비 ${unit.itemIds.length}`}</small></span>
            </button>)}</div>}
          </section>

          </div><UnitEditor key={selectedUnit?.instanceId || pendingChampionId || 'empty'} catalog={catalog} unit={selectedUnit} pendingChampionId={pendingChampionId} onPatch={patchUnit} onRemove={() => { history.update({ ...draft, units: draft.units.filter(unit => unit.instanceId !== selectedId) }); resetSelection(); }} onAddBench={() => addUnit(null)} onCancel={resetSelection} onDuplicate={duplicateSelected} readonly={readonly} />
<section ref={catalogSection} tabIndex={-1} className="panel catalog-panel" aria-label="기물 목록"><header className="panel-title"><h2>기물 목록</h2><span className="tiny-label">{catalog.champions.length}개</span></header><label className="search-input catalog-search"><Icon name="search" size={16} /><input type="search" placeholder="기물 이름 검색" aria-label="기물 검색" value={championSearch} onChange={event => setChampionSearch(event.target.value)} /></label>
            <div className="cost-filters" role="group" aria-label="코스트 필터"><button aria-pressed={cost === 'all'} onClick={() => setCost('all')}>전체</button>{costs.map(value => <button key={value} aria-pressed={cost === value} onClick={() => setCost(value)}>{value}</button>)}</div>
            <div className="catalog-list" aria-label="기물 검색 결과">
              {displayedChampions.map((champion, index) => <button key={champion.id} className={`champion-button ${pendingChampionId === champion.id ? 'active' : ''}`} data-cost={champion.cost ?? undefined} disabled={readonly} aria-pressed={pendingChampionId === champion.id}
                onClick={() => { setPendingChampionId(champion.id); setSelectedId(null); if (window.matchMedia('(max-width: 820px)').matches) goToPanel(boardSection.current); }}>
                <Portrait entry={champion} variant="splash" eager={index < 12} hideFallback />
                <span>{champion.name}</span><span className={`cost cost-${champion.cost ?? 'unknown'}`} aria-label={champion.cost == null ? '코스트 미확인' : `${champion.cost}코스트`}>{champion.cost ?? '—'}</span>
              </button>)}
              {!displayedChampions.length && <p className="catalog-empty">검색 결과가 없어요.</p>}
            </div>

          </section>
          <details className="panel notes-panel">
            <summary><span><Icon name="note" size={18} />플레이 메모</span><Icon name="chevron" size={16} /></summary>
            <div className="notes-content"><label className="sr-only" htmlFor="deck-notes">플레이 메모</label><textarea id="deck-notes" value={draft.notes} maxLength={10_000} readOnly={readonly} onChange={event => history.update({ ...draft, notes: event.target.value })} placeholder="초반 구성이나 대체 기물" rows={4} /></div>
          </details>
          </div>
          {(persistence.status || (saved && !readonly)) && <footer className="editor-footnote">
            {persistence.status && <span role="status">{persistence.status}</span>}
            {saved && !readonly && <div className="button-row">
              <button className="button ghost compact" disabled={saving || dialogBusy} onClick={() => showDialog({ type: 'confirm', title: '이 덱의 공유를 종료할까요?', description: '이 덱의 공유 코드가 모두 만료됩니다.', action: () => void endShares() })}>공유 종료</button>
              <button className="button ghost compact danger-text" disabled={saving || dialogBusy} onClick={() => showDialog({ type: 'confirm', title: '저장한 덱을 삭제할까요?', description: '저장한 덱과 공유가 삭제됩니다.', destructive: true, action: () => void removeSaved() })}>내 덱 삭제</button>
            </div>}
          </footer>}
        </>}
      </main></StudyContent>}
      {view === 'decks' && <StudyContent access={builderAccess}><MyDecks catalog={catalog} onOpen={deck => void openStored(deck)} onNew={createNew} onNotice={notify} refreshKey={listRefresh + connectionVersion} /></StudyContent>}
      {view === 'observed' && <ObservedCompositions key={`${connectionVersion}:${submittedSearch}`} initialSearch={submittedSearch} catalog={currentCatalog} onUse={useComposition} onNew={createNew} onPractice={() => setView('practice')} />}
      <PracticeView key={`practice:${connectionVersion}:${currentCatalog?.releaseId ?? ''}`} active={view === 'practice'}
        catalog={currentCatalog ?? (catalog===bundledCatalog ? catalog : null)} catalogError={catalogError} loading={catalogLoading}
        draft={draft} onRetry={() => setConnectionVersion(value => value + 1)}
        onUse={next => load(next, null, false, currentCatalog ?? bundledCatalog)} />
      {view === 'catalog' && <CatalogView catalog={currentCatalog} loading={catalogLoading} error={catalogError} onRetry={() => setConnectionVersion(value => value + 1)} />}
      {view === 'settings' && <SettingsView disabled={saving || dialogBusy} notify={notify} onClearDraft={discardDraft} draftAvailable={builderAccess==='ready' && Boolean(persistence.origin)} onChange={() => {
        openingRequest.current++;
        setDialogs(old=>Object.fromEntries(Object.entries(old).filter(([,state])=>state.dialog?.type==='import')));
        setSaved(null); setCurrentCatalog(null); setCatalog(null); setBaseline(deckSignature(emptyDeck(draft.releaseId)));
        setConnectionVersion(value => value + 1); setListRefresh(value => value + 1);
      }} />}
    </div>
    <div className={`toast ${notice ? 'visible' : ''}`} role="status" aria-live="polite">{notice && <><Icon name="info" size={17} /><span>{notice}</span><button className="icon-button" aria-label="알림 닫기" onClick={() => setNotice('')}><Icon name="close" size={15} /></button></>}</div>
    <Activity mode={builderAccess==='ready'?'visible':'hidden'}>
    {dialog?.type === 'confirm' && <Modal title={dialog.title} onClose={closeDialog}><p className="modal-description">{dialog.description}</p><div className="modal-actions"><button className="button ghost" onClick={closeDialog}>취소</button><button className={`button ${dialog.destructive ? 'danger' : 'primary'}`} disabled={saving || dialogBusy} onClick={dialog.action}>계속하기</button></div></Modal>}
    {dialog?.type === 'import' && <Modal title="TFTGG JSON 가져오기" wide onClose={closeDialog}><p className="modal-description">배치·별·장비가 포함된 TFTGG/1 JSON을 붙여 넣으세요. 해당 버전의 카탈로그로 검증하며, 실패해도 현재 입력은 유지됩니다.</p><label className="sr-only" htmlFor="import-json">가져올 덱 JSON</label><textarea className="json-input" id="import-json" value={dialogText} onChange={event => setDialogText(event.target.value)} placeholder='{"format":"TFTGG/1","deck":…}' spellCheck={false} />{dialogError && <p className="field-error" role="alert">{dialogError}</p>}<div className="modal-actions"><button className="button ghost" onClick={closeDialog}>취소</button><button className="button primary" disabled={opening || !dialogText.trim()} onClick={() => { try { void load(parseDeckJson(dialogText)).catch(error => setDialogError(errorMessage(error))); } catch (error) { setDialogError(errorMessage(error)); } }}>{opening ? '카탈로그 확인 중…' : '검증하고 가져오기'}</button></div></Modal>}
    {dialog?.type === 'export' && <Modal title="덱 JSON 내보내기" wide onClose={closeDialog}><p className="modal-description">전체 기물·별·장비·배치를 보존하는 TFTGG 형식이에요. Riot 팀 플래너 코드와 다릅니다.</p><label className="sr-only" htmlFor="export-json">덱 내보내기 JSON</label><textarea id="export-json" className="json-input" readOnly value={exportDeckJson(draft)} spellCheck={false} /><div className="modal-actions"><button className="button" onClick={() => { const blob = new Blob([exportDeckJson(draft)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'tftgg-deck.json'; a.click(); URL.revokeObjectURL(url); }}>파일로 저장</button><button className="button primary" onClick={() => { void copyText(exportDeckJson(draft)).then(() => notify('덱 JSON을 복사했어요.')).catch(error => notify(errorMessage(error))); }}><Icon name="copy" />JSON 복사</button></div></Modal>}
    {dialog?.type === 'share-input' && <Modal title="공유 덱 열기" onClose={closeDialog}><p className="modal-description">공유 코드를 입력하면 저장된 배치·별·장비를 읽기 전용으로 볼 수 있어요. 내 작업공간으로 복사해 편집할 수 있습니다.</p><form onSubmit={event => { event.preventDefault(); void importShared(); }}><label htmlFor="share-code">TFTGG 공유 코드</label><input id="share-code" value={dialogText} onChange={event => setDialogText(event.target.value)} placeholder="TFTGG:공유 ID" spellCheck={false} />{dialogError && <p className="field-error" role="alert">{dialogError}</p>}<div className="modal-actions"><button className="button primary" type="submit" disabled={dialogBusy || !dialogText.trim()}>{dialogBusy ? '불러오는 중…' : '공유 덱 열기'}</button></div></form></Modal>}
    {dialog?.type === 'share-result' && <Modal title="읽기 전용 공유 코드" onClose={closeDialog}><p className="modal-description">이 코드를 가진 사람은 메모를 포함한 덱을 볼 수 있어요. 공유본은 생성 당시 구성으로 고정됩니다. 원본을 수정해도 공유본은 바뀌지 않으며, 공유 종료 또는 원본 삭제 시 더 이상 열리지 않습니다.</p><label htmlFor="share-result">공유 코드</label><input id="share-result" readOnly value={dialog.code} /><div className="modal-actions"><button className="button primary" onClick={() => { void copyText(dialog.code).then(() => notify('공유 코드를 복사했어요.')).catch(error => notify(errorMessage(error))); }}><Icon name="copy" />코드 복사</button></div></Modal>}
    </Activity>
  </div>;
}
