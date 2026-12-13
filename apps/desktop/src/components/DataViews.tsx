import { useEffect, useMemo, useState } from 'react';
import { api, ApiError, errorMessage, getApiBaseUrl } from '../api';
import type { Catalog, Composition, CompositionPage, Deck, Page } from '../types';
import { deckInput, displayDate, validateDeck } from '../model';
import { Icon } from './Icon';
import { Portrait } from './Portrait';
import { CompositionDetails } from './CompositionDetails';

function Pagination({ page, pages, total, loading, onPage }: { page: number; pages: number; total: number; loading: boolean; onPage: (page: number) => void }) {
  return <div className="pagination"><span>전체 {total.toLocaleString()}개</span><div><button className="button ghost" disabled={!page || loading} onClick={() => onPage(page - 1)}>이전</button><span>{pages ? page + 1 : 0} / {pages}</span><button className="button ghost" disabled={page + 1 >= pages || loading} onClick={() => onPage(page + 1)}>다음</button></div></div>;
}

export function MyDecks({ catalog, onOpen, onNew, refreshKey, onNotice }: { catalog: Catalog | null; onOpen: (deck: Deck) => void; onNew: () => void; refreshKey: number; onNotice: (message: string) => void }) {
  const [page, setPage] = useState(0); const [data, setData] = useState<Page<Deck> | null>(null);
  const [loading, setLoading] = useState(false); const [error, setError] = useState(''); const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState(''); const [search, setSearch] = useState(''); const [cloning, setCloning] = useState<string | null>(null);
  useEffect(() => {
    let active = true; setLoading(true); setError('');
    api<Page<Deck>>('GET', `/api/v1/decks?page=${page}&size=12&search=${encodeURIComponent(search)}`).then(value => { if (active) setData(value); })
      .catch(error => { if (active) setError(errorMessage(error)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, refreshKey, retry, search]);
  const champions = useMemo(() => new Map(catalog?.champions.map(entry => [entry.id, entry]) || []), [catalog]);
  async function duplicate(deck: Deck) {
    if (cloning) return;
    setCloning(deck.id); setError('');
    try {
      const origin = await getApiBaseUrl();
      const latest = await api<Deck>('GET', `/api/v1/decks/${encodeURIComponent(deck.id)}`, undefined, origin);
      const matching = catalog?.releaseId === latest.releaseId ? catalog : await api<Catalog>('GET', `/api/v1/catalog/${encodeURIComponent(latest.releaseId)}`, undefined, origin);
      const suffix = ' 복사본';
      const snapshot = validateDeck({ ...deckInput(latest), name: latest.name.slice(0, 120 - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + suffix }, matching);
      await api<Deck>('POST', '/api/v1/decks', snapshot, origin);
      setPage(0); setRetry(value => value + 1); onNotice('덱을 복제했어요.');
    } catch (error) { setError(error instanceof ApiError && error.status === 0 ? '목록을 새로고침해 복제본이 있는지 확인해 주세요.' : errorMessage(error)); }
    finally { setCloning(null); }
  }
  return <section className="page-content">
    <div className="page-heading"><div><h1>내 덱</h1></div><button className="button primary" onClick={onNew}><Icon name="plus" />새 덱 만들기</button></div>
    <form className="list-search" onSubmit={event => { event.preventDefault(); setPage(0); setSearch(query.trim()); }}><label className="search-input"><Icon name="search" /><input aria-label="내 덱 이름 검색" type="search" maxLength={100} placeholder="저장한 덱 이름 검색" value={query} onChange={event => setQuery(event.target.value)} /></label><button className="button" type="submit">검색</button></form>
    {error && <div className="error-box" role="alert"><p>{error}</p><button className="button" onClick={() => setRetry(value => value + 1)}>다시 불러오기</button></div>}
    {loading && <p className="loading-line" role="status">저장된 덱을 불러오는 중…</p>}
    {!loading && !error && !data?.items.length && <div className="empty-state"><Icon name="folder" size={34} /><h2>{search ? '검색 결과가 없어요' : '저장한 덱이 없어요'}</h2>{search ? <button className="button" onClick={() => { setQuery(''); setSearch(''); setPage(0); }}>검색 지우기</button> : <button className="button primary" onClick={onNew}>덱 만들기<Icon name="arrow" /></button>}</div>}
    {!!data?.items.length && <div className={`saved-decks ${loading ? 'is-loading' : ''}`}>{data.items.map(deck => <article className="saved-deck-row" key={deck.id}>
      <div className="saved-deck-info"><h2>{deck.name}</h2><p>{deck.units.length}개 기물 · {displayDate(deck.updatedAt)}</p><div className="mini-units">{deck.units.slice(0, 12).map(unit => <span key={unit.instanceId} title={champions.get(unit.characterId)?.name}><Portrait entry={champions.get(unit.characterId)} /></span>)}{deck.units.length > 12 && <span className="muted">+{deck.units.length - 12}</span>}</div></div>
      <div className="saved-deck-actions"><button className="button ghost" disabled={loading || Boolean(cloning)} onClick={() => void duplicate(deck)}><Icon name="copy" size={16} />{cloning === deck.id ? '복제 중…' : '복제'}</button><button className="button" disabled={loading || Boolean(cloning)} onClick={() => onOpen(deck)}>덱 열기<Icon name="arrow" size={16} /></button></div>
    </article>)}</div>}
    {data && <Pagination page={data.page} pages={data.totalPages} total={data.totalElements} loading={loading} onPage={setPage} />}
  </section>;
}

export function ObservedCompositions({ catalog, onUse, onNew, onPractice, initialSearch = '' }: { catalog: Catalog | null; onUse: (composition: Composition) => void; onNew: () => void; onPractice: () => void; initialSearch?: string }) {
  const [page, setPage] = useState(0); const [query, setQuery] = useState(initialSearch); const [search, setSearch] = useState(initialSearch);
  const [data, setData] = useState<CompositionPage | null>(null); const [loading, setLoading] = useState(false);
  const [error, setError] = useState(''); const [retry, setRetry] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false); const [sort, setSort] = useState('sample'); const [minSamples, setMinSamples] = useState(1); const [selected, setSelected] = useState<Composition | null>(null);
  const champions = useMemo(() => new Map(catalog?.champions.map(entry => [entry.id, entry]) || []), [catalog]);
  useEffect(() => {
    let active = true; setLoading(true); setError('');
    api<CompositionPage>('GET', `/api/v1/compositions?page=${page}&size=20&search=${encodeURIComponent(search)}&sort=${sort}&minSamples=${minSamples}`).then(value => { if (active) setData(value); })
      .catch(error => { if (active) setError(errorMessage(error)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, search, retry, sort, minSamples]);
  return <section className="page-content explore-page">
    <div className="page-heading"><div><h1>덱 탐색</h1></div><div className="button-row explore-actions">
      <button className="button" onClick={onNew}><Icon name="plus" size={17} />직접 덱 만들기</button>
      <button className="button primary" onClick={onPractice}><Icon name="board" size={17} />내 기물로 덱 연습</button>
    </div></div>
    <div className={`explore-controls ${filtersOpen ? 'filters-open' : ''}`}><form className="list-search" onSubmit={event => { event.preventDefault(); setPage(0); setSearch(query.trim()); }}><label className="search-input"><Icon name="search" /><input id="composition-search" type="search" maxLength={100} value={query} onChange={event => setQuery(event.target.value)} placeholder="기물 이름으로 검색" aria-label="관측 조합 검색" /></label><button className="button" type="submit">검색</button></form><button className="button filter-toggle" aria-expanded={filtersOpen} aria-controls="observation-filters" onClick={() => setFiltersOpen(value => !value)}>필터{(sort !== 'sample' || minSamples > 1) && <span className="filter-applied">적용</span>}<Icon name="chevron" size={14} /></button><div id="observation-filters" className="observation-filters"><label>정렬<select aria-label="관측 조합 정렬" value={sort} onChange={event => { setSort(event.target.value); setPage(0); }}><option value="sample">표본 많은 순</option><option value="placement">평균 순위 낮은 순</option><option value="top4">순방률 높은 순</option></select></label><label>최소 표본<select aria-label="최소 관측 표본" value={minSamples} onChange={event => { setMinSamples(Number(event.target.value)); setPage(0); }}>{[1,2,3,5,10,30,100].map(value => <option key={value} value={value}>{value}보드 이상</option>)}</select></label></div></div>
    {error && <div className="error-box" role="alert"><p>{error}</p><button className="button" onClick={() => setRetry(value => value + 1)}>다시 불러오기</button></div>}
    {loading && <p className="loading-line" role="status">관측 기록을 불러오는 중…</p>}
    {!loading && !error && !data?.items.length && <div className="empty-state"><Icon name="search" size={34} /><h2>{search || minSamples > 1 ? '검색 결과가 없어요' : '아직 관측 조합이 없어요'}</h2>{(search || minSamples > 1) && <button className="button" onClick={() => { setQuery(''); setSearch(''); setMinSamples(1); setPage(0); }}>검색 조건 지우기</button>}</div>}
    {!!data?.items.length && <div className={`composition-list ${loading ? 'is-loading' : ''}`}>{data.items.map((composition, rowIndex) => <article className="composition-row" key={composition.id}>
      <div className="composition-main">{composition.setNumber !== catalog?.setNumber && <div className="row-meta"><span>세트 {composition.setNumber}</span></div>}
        <div className="composition-units">{composition.unitIds.map((id, index) => <span className="composition-unit" key={`${id}-${index}`}><Portrait entry={champions.get(id)} eager={rowIndex === 0 && index < 12} /><span>{champions.get(id)?.name || '이름 미확인'}</span></span>)}</div>
      </div>
      <div className="composition-numbers"><div><span>표본</span><b>{composition.sampleBoards.toLocaleString()}보드</b></div><div><span>평균 순위</span><b>{composition.averagePlacement.toFixed(2)}</b></div><div><span>순방률</span><b>{(composition.top4Rate * 100).toFixed(1)}%</b></div><div><span>1위 비율</span><b>{(composition.winRate * 100).toFixed(1)}%</b></div></div>
      <div className="composition-actions"><button className="button ghost" disabled={loading} onClick={() => setSelected(composition)}>관측 상세<Icon name="info" size={16} /></button><button className="button" disabled={loading || !catalog} onClick={() => onUse(composition)}>구성 가져오기<Icon name="arrow" size={16} /></button></div>
    </article>)}</div>}
    {data && <p className="source-updated">Riot 경기 기록 · {data.dataSummary.matches.toLocaleString()}경기</p>}
    {data && <Pagination page={data.page} pages={data.totalPages} total={data.totalElements} loading={loading} onPage={setPage} />}
    {selected && <CompositionDetails composition={selected} catalog={catalog} onClose={() => setSelected(null)} onUse={onUse} />}
  </section>;
}
