import { useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage, getApiBaseUrl } from '../api';
import { deckInput, MAX_UNITS, newUnit } from '../model';
import { bundledPractice, createPracticePlan, createPracticeSearch, type PracticeCandidate, type PracticeInput } from '../practice';
import { craftPracticeItem, PRACTICE_COMPONENT_IDS, practiceRecipes } from '../practice-recipes';
import type { Catalog, CatalogEntry, Champion, DeckInput } from '../types';
import { Board } from './Board';
import { Icon } from './Icon';
import { Portrait } from './Portrait';
import { PracticeItems } from './PracticeItems';
import './practice.css';

import {readAccess, type Access} from '../practice-access';
type Picker = 'champions' | 'items';
type Search = ReturnType<typeof createPracticeSearch>;
type Candidates = Awaited<ReturnType<Search>>;
type Review = { input: PracticeInput; catalog: Catalog } & ({ candidates: Candidates } | { error: string });
const exampleUnits = ['DA_Gnar19', 'DA_Olaf19'];
const exampleParts = ['DA_Component_RecurveBow', 'DA_Component_NeedlesslyLargeRod'];
const components = new Set(PRACTICE_COMPONENT_IDS);

function counts(ids: readonly string[]) {
  const result = new Map<string, number>();
  for (const id of ids) result.set(id, (result.get(id) ?? 0) + 1);
  return [...result];
}

function entryNames(ids: readonly string[], lookup: ReadonlyMap<string, CatalogEntry>) {
  return counts(ids).map(([id, count]) => `${lookup.get(id)?.name ?? id}${count > 1 ? ` ×${count}` : ''}`).join(', ');
}

function OwnedEntries({ ids, lookup, label, onRemove }: {
  ids: string[]; lookup: ReadonlyMap<string, CatalogEntry>; label: string; onRemove: (id: string) => void;
}) {
  return <section className="practice-owned-group" aria-label={label}>
    <h3>{label} <span>{ids.length}개</span></h3>
    {ids.length ? <ul className="practice-owned">{counts(ids).map(([id, count]) => {
      const entry = lookup.get(id);
      const cost = (entry as Champion | undefined)?.cost;
      return <li key={id}><button type="button" className="practice-owned-chip" onClick={() => onRemove(id)}
        aria-label={`${entry?.name ?? id}${cost != null ? ` · ${cost}코스트` : ''} 한 개 빼기`}>
        <Portrait entry={entry} /><span>{entry?.name ?? id}{count > 1 && <b> ×{count}</b>}</span><Icon name="close" size={13} />
      </button></li>;
    })}</ul> : <p className="muted small">선택 전</p>}
  </section>;
}

export function PracticeView({ active, catalog, catalogError, loading, draft, onRetry, onUse }: {
  active: boolean; catalog: Catalog | null; catalogError: string; loading: boolean; draft: DeckInput;
  onRetry: () => void; onUse: (deck: DeckInput) => Promise<void>;
}) {
  const [input, setInput] = useState<PracticeInput>({ units: [], itemIds: [] });
  const [example, setExample] = useState(false);
  const [picker, setPicker] = useState<Picker>('champions');
  const [query, setQuery] = useState('');
  const [access, setAccess] = useState<Access>(window.tftgg ? 'checking' : 'ready');
  const [review, setReview] = useState<Review | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [openError, setOpenError] = useState('');
  const [opening, setOpening] = useState(false);
  const [lastCraft, setLastCraft] = useState<{ name: string; before: string[] } | null>(null);
  const search = useRef<{ base: string; catalog: Catalog; run: Search } | null>(null);
  const openRequest = useRef(0);
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const resultTitle = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!active) {
      if (window.tftgg) setAccess('checking');
      return;
    }
    setOpening(false);
    pageTitle.current?.focus({ preventScroll: true });
    if (!window.tftgg) return () => { openRequest.current++; };
    let watching = true;
    let checking = false;
    setAccess('checking');
    async function refresh() {
      if (checking) return;
      checking = true;
      const value = await readAccess();
      if (watching) {
        setAccess(value);
        if (value !== 'ready') {
          openRequest.current++;
          setOpening(false);
        }
      }
      checking = false;
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    window.addEventListener('focus', refresh);
    return () => {
      watching = false;
      openRequest.current++;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [active]);

  useEffect(() => {
    if (!active || !catalog || access !== 'ready' || (!input.units.length && !input.itemIds.length)) return;
    const currentCatalog = catalog;
    let current = true;
    async function findCandidates() {
      if (currentCatalog.source==='bundle') return bundledPractice(currentCatalog,input);
      const base = await getApiBaseUrl();
      if (!current) return;
      if (search.current?.base !== base || search.current.catalog !== currentCatalog) {
        search.current = { base, catalog: currentCatalog, run: createPracticeSearch(currentCatalog, base) };
      }
      return search.current.run(input, () => current);
    }
    async function compare() {
      try {
        const candidates = await findCandidates();
        if (!current || !candidates) return;
        const after = await readAccess();
        if (!current) return;
        setAccess(after);
        if (after !== 'ready') return;
        setReview({ input, catalog: currentCatalog, candidates });
        setSelectedId(candidates.candidates[0]?.composition.id ?? null);
      } catch (error) {
        if (current) setReview({ input, catalog: currentCatalog, error: errorMessage(error) });
      }
    }
    const timer = setTimeout(() => void compare(), 150);
    return () => { current = false; clearTimeout(timer); };
  }, [active, catalog, input, access, retry]);

  const champions = useMemo(() => new Map(catalog?.champions.map(entry => [entry.id, entry])), [catalog]);
  const items = useMemo(() => new Map(catalog?.items.map(entry => [entry.id, entry])), [catalog]);
  const recipes = useMemo(() => catalog ? practiceRecipes(catalog, input.itemIds) : [], [catalog, input.itemIds]);
  const parts = recipes.length ? PRACTICE_COMPONENT_IDS.flatMap(id => items.get(id) ?? []) : [];
  const options = useMemo(() => {
    if (!catalog) return [];
    const term = query.trim().toLocaleLowerCase();
    return [...catalog[picker]].filter(entry => entry.name.toLocaleLowerCase().includes(term))
      .sort((a, b) => (picker === 'champions' ? ((a as Champion).cost ?? 99) - ((b as Champion).cost ?? 99) : 0)
        || a.name.localeCompare(b.name, 'ko'));
  }, [catalog, picker, query]);
  const currentReview = review?.input === input && review.catalog === catalog ? review : null;
  const results = currentReview && 'candidates' in currentReview ? currentReview.candidates : null;
  const error = currentReview && 'error' in currentReview ? currentReview.error : '';
  const selected = results?.candidates.find(candidate => candidate.composition.id === selectedId) ?? results?.candidates[0];
  const plan = useMemo(() => catalog && selected ? createPracticePlan(input, catalog, selected) : null, [catalog, input, selected]);
  const comparing = Boolean(catalog && (input.units.length || input.itemIds.length) && !currentReview && access === 'ready');
  const mayImport = Boolean(catalog && draft.releaseId === catalog.releaseId && draft.units.length);
  const hasExample = Boolean(catalog && exampleUnits.every(id => champions.has(id)) && exampleParts.every(id => items.has(id)));
  const visibleOptions = picker === 'items' && !query.trim() && parts.length ? options.filter(entry => !components.has(entry.id)) : options;

  function changeInput(value: PracticeInput) {
    setInput(value);
    setOpenError('');
    setOpening(false);
    setLastCraft(null);
    openRequest.current++;
  }

  function add(entry: CatalogEntry) {
    if (picker === 'champions') changeInput({ ...input, units: [...input.units, newUnit(entry.id, null)] });
    else changeInput({ ...input, itemIds: [...input.itemIds, entry.id] });
  }

  function remove(id: string, kind: Picker) {
    if (kind === 'champions') {
      const index = input.units.map(unit => unit.characterId).lastIndexOf(id);
      changeInput({ ...input, units: input.units.filter((_, position) => position !== index) });
    } else {
      const index = input.itemIds.lastIndexOf(id);
      changeInput({ ...input, itemIds: input.itemIds.filter((_, position) => position !== index) });
    }
  }

  function startExample() {
    changeInput({ units: exampleUnits.map(id => newUnit(id, null)), itemIds: [...exampleParts] });
    setExample(true);
  }

  function craft(id: string) {
    if (!catalog) return;
    const next = craftPracticeItem(catalog, input.itemIds, id);
    if (!next) return;
    changeInput({ ...input, itemIds: next });
    setLastCraft({ name: items.get(id)?.name ?? id, before: input.itemIds });
  }

  function showResults() {
    resultTitle.current?.focus({ preventScroll: true });
    resultTitle.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  async function openBuilder(candidate?: PracticeCandidate) {
    if (!catalog || (!candidate && !input.units.length) || opening || access !== 'ready') return;
    const attempt = ++openRequest.current;
    setOpening(true);
    setOpenError('');
    try {
      const before = await readAccess();
      if (attempt !== openRequest.current) return;
      setAccess(before);
      if (before !== 'ready') return;
      const next = createPracticePlan(input, catalog, candidate);
      const needed = candidate?.missingIds.length ? `더 필요한 기물 · ${entryNames(candidate.missingIds, champions)}` : '';
      const assigned = next.equipment.map(gear => {
        const unit = next.deck.units.find(value => value.instanceId === gear.instanceId);
        return `${unit ? champions.get(unit.characterId)?.name : ''}에 ${items.get(gear.itemId)?.name}`;
      });
      const notes = [needed, assigned.length ? `장비 예시 · ${assigned.join(', ')}` : ''].filter(Boolean).join('\n');
      await onUse({ ...next.deck, notes });
    } catch (failure) {
      if (attempt === openRequest.current) setOpenError(errorMessage(failure));
    } finally {
      if (attempt === openRequest.current) setOpening(false);
    }
  }

  if (!active) return null;
  return <main className="page-content practice-page">
    <div className="page-heading practice-heading">
      <h1 ref={pageTitle} tabIndex={-1}>내 기물로 덱 연습</h1>
      <p>경기 전후에 가진 기물과 아이템으로 덱을 골라 보세요.</p>
    </div>
    {access !== 'ready' && <div className="practice-access" role="status">
      <Icon name="info" />
      <div><b>{access === 'checking' ? 'TFT 실행 확인 중…' : access === 'unknown' ? '실행 상태를 확인하지 못했어요' : access === 'tft-running' ? 'TFT 클라이언트 실행 중' : '리그 게임 실행 중'}</b>
        {access !== 'checking' && <p>{access === 'unknown' ? '잠시 후 실행 상태를 다시 확인해요.' : '게임을 닫으면 이곳에서 연습을 이어갈 수 있어요.'}</p>}</div>
    </div>}
    {loading && <p className="loading-line" role="status">기물과 아이템을 불러오는 중…</p>}
    {!loading && catalog?.source==='bundle' && <div className="inline-note" role="status">
      오프라인 · 설치된 세트 {catalog.setNumber} 자료로 연습해요.
      <button className="button" onClick={onRetry}>서버 다시 연결</button>
    </div>}
    {!loading && !catalog && <div className="error-box" role="alert"><p>{catalogError || '기물과 아이템을 불러오지 못했어요.'}</p><button className="button" onClick={onRetry}>목록 다시 불러오기</button></div>}
    {catalog && access === 'ready' && <div className="practice-grid">
      <section className="panel practice-input" aria-labelledby="practice-input-title">
        <div className="practice-panel-title">
          <h2 id="practice-input-title">{example ? '연습 예시' : '가진 기물과 아이템'}</h2>
          {example && <button className="button ghost" onClick={() => { changeInput({ units: [], itemIds: [] }); setExample(false); }}>예시 지우기</button>}
          {!example && mayImport && <button className="button ghost" onClick={() => changeInput({ units: deckInput(draft).units, itemIds: input.itemIds })}>팀 빌더 기물 복사</button>}
        </div>
        <div className="practice-fieldset">
          <div className="practice-owned-groups">
            <OwnedEntries label="내 기물" ids={input.units.map(unit => unit.characterId)} lookup={champions} onRemove={id => remove(id, 'champions')} />
            <OwnedEntries label="남는 아이템" ids={input.itemIds} lookup={items} onRemove={id => remove(id, 'items')} />
          </div>
          <div className="practice-pick-kind" role="group" aria-label="추가할 종류">
            <button className="button" aria-pressed={picker === 'champions'} onClick={() => { setPicker('champions'); setQuery(''); }}>기물 추가</button>
            <button className="button" aria-pressed={picker === 'items'} onClick={() => { setPicker('items'); setQuery(''); }}>재료·아이템 추가</button>
          </div>
          {picker === 'items' && !query.trim() && parts.length > 0 && <div className="practice-components" role="group" aria-label="기본 재료">
            {parts.map(entry => <button key={entry.id} className="icon-button" type="button" aria-label={`${entry.name} 추가`} title={entry.name} onClick={() => add(entry)}><Portrait entry={entry} /></button>)}
          </div>}
          <label className="search-input practice-search"><Icon name="search" /><input type="search" value={query} maxLength={100}
            onChange={event => setQuery(event.target.value)} placeholder={picker === 'champions' ? '기물 이름으로 검색' : '아이템 이름으로 검색'}
            aria-label={picker === 'champions' ? '연습 기물 검색' : '연습 아이템 검색'} /></label>
          <div key={picker} className="practice-options" role="group" aria-label={picker === 'champions' ? '기물 목록' : '아이템 목록'}>
            {visibleOptions.map(entry => {
              const cost = picker === 'champions' ? (entry as Champion).cost : null;
              return <button key={entry.id} type="button" className="practice-option" disabled={picker === 'champions' && input.units.length >= MAX_UNITS}
                aria-label={`${entry.name}${cost != null ? ` ${cost}코스트` : ''} 추가`} onClick={() => add(entry)}>
                <Portrait entry={entry} releaseId={catalog.releaseId} /><span><b>{entry.name}</b>{cost !== null && <small>{cost}코스트</small>}</span><Icon name="plus" size={14} />
              </button>;
            })}
            {!visibleOptions.length && <p className="muted">검색 결과가 없어요.</p>}
          </div>
          {input.units.length > 0 && <div className="practice-input-actions">
            <button className="button practice-jump-results" onClick={showResults}>덱·아이템 보기<Icon name="chevron" size={16} /></button>
            <button className="button ghost" disabled={opening} onClick={() => void openBuilder()}>내 기물만 배치</button>
          </div>}
        </div>
      </section>

      <section className="panel practice-results" aria-labelledby="practice-results-title" aria-busy={comparing}>
        <div className="practice-panel-title">
          <div><h2 id="practice-results-title" ref={resultTitle} tabIndex={-1}>가까운 덱</h2>
            {results && <span className="muted small">관측 조합 {results.considered}개 비교</span>}
          </div>
          {selected && <button className="button primary" disabled={opening} onClick={() => void openBuilder(selected)}>팀 빌더에서 열기<Icon name="arrow" size={16} /></button>}
        </div>
        {error && <div className="error-box" role="alert"><p>{error}</p><button className="button" onClick={() => { search.current = null; setReview(null); setRetry(value => value + 1); }}>다시 비교</button></div>}
        {openError && <div className="error-box" role="alert">{openError}</div>}
        {!results && !error && <div className="practice-empty" role={comparing ? 'status' : undefined}>
          <h3>{comparing ? '가진 기물과 아이템으로 덱을 찾는 중…' : '기물이나 아이템을 골라 보세요'}</h3>
          {!comparing && hasExample && !input.itemIds.length && <button className="button primary" onClick={startExample}><Icon name="board" size={16} />예시로 시작</button>}
        </div>}
        {results && !results.candidates.length && <div className="practice-empty"><h3>겹치는 관측 조합이 없어요</h3><p>{input.units.length ? '내 기물만 배치해서 직접 덱을 만들 수 있어요.' : '기물이나 완성 아이템을 넣거나 재료 두 개를 조합해 보세요.'}</p></div>}
        {results && results.candidates.length > 0 && <div className="practice-candidates" role="group" aria-label="연습할 조합">
          {results.candidates.map(candidate => {
            const otherRosters = results.candidates.filter(choice => choice !== candidate).map(choice => new Set(choice.composition.unitIds));
            const unique = candidate.composition.unitIds.filter(id => otherRosters.length > 0 && otherRosters.every(roster => !roster.has(id)));
            const previewIds = [...new Set([...unique, ...candidate.missingIds, ...candidate.matchedIds])].slice(0, 2);
            return <button key={candidate.composition.id} type="button" className="practice-candidate" disabled={opening}
              aria-pressed={candidate.composition.id === selected?.composition.id} onClick={() => setSelectedId(candidate.composition.id)}>
              <span className="practice-candidate-roster">{previewIds.map((id, index) => <Portrait key={`${id}-${index}`} entry={champions.get(id)} />)}</span>
              <span className="practice-candidate-copy"><strong>{entryNames(previewIds, champions)}</strong>
                <span>기물 {candidate.matchedIds.length}개 일치 · 장비 {candidate.matchingItemIds.length}종 일치{candidate.craftableItemIds.length > 0 && ' · 조합 가능'}</span></span>
            </button>;
          })}
        </div>}
        {(selected && plan || input.itemIds.length > 0) && <div className={`practice-plan${selected && plan ? '' : ' practice-plan--items-only'}`}>
          <div className="practice-plan-body">
            <div className="practice-target-pane">
              <PracticeItems recipes={recipes} candidate={selected} plan={plan} champions={champions} items={items}
                craftedName={lastCraft?.name} onCraft={craft} onUndo={() => { if (lastCraft) changeInput({ ...input, itemIds: lastCraft.before }); }} />
              {selected && <section className="practice-needed" aria-label="더 필요한 기물">
                <h3>더 필요한 기물 <span>{selected.missingIds.length}개</span></h3>
                {selected.missingIds.length ? <ul>{counts(selected.missingIds).map(([id, count]) => {
                  const champion = champions.get(id);
                  return <li key={id}><Portrait entry={champion} /><span>{champion?.name ?? id}{count > 1 && ` ×${count}`}</span>
                    {champion?.cost != null && <small>{champion.cost}코스트</small>}</li>;
                })}</ul> : <p className="muted small">모두 갖고 있어요.</p>}
              </section>}
            </div>
            {selected && plan && <div className="practice-board-pane">
              <div className="practice-board-title"><h3>배치 예시</h3><span className="muted small">관측 {selected.composition.sampleBoards}판</span></div>
              <Board units={plan.deck.units} champions={champions} items={items} readonly />
              <p className="muted small">앞줄에 버티는 기물, 뒷줄에 공격하는 기물을 놓아 보세요.</p>
            </div>}
          </div>
        </div>}
      </section>
    </div>}
  </main>;
}
