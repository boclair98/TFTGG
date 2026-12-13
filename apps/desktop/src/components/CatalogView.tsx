import { useMemo, useState } from 'react';
import type { Catalog, CatalogEntry, Champion } from '../types';
import { plainDescription } from '../model';
import { Icon } from './Icon';
import { Portrait } from './Portrait';
import { Modal } from './Modal';

type Category = 'champions' | 'items' | 'augments' | 'traits';
const labels: Record<Category, string> = { champions: '기물', items: '장비', augments: '증강', traits: '특성' };

export function CatalogView({ catalog, loading, error, onRetry }: { catalog: Catalog | null; loading: boolean; error: string; onRetry: () => void }) {
  const [category, setCategory] = useState<Category>('champions'); const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<(CatalogEntry & { cost?: number | null; description?: string | null }) | null>(null);
  const [limit, setLimit] = useState(60);
  const entries = useMemo(() => (catalog?.[category] || []).filter(value => `${value.name} ${value.id} ${'description' in value ? plainDescription(value.description as string | null) : ''}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())), [catalog, category, search]);
  return <main className="page-content catalog-page"><div className="page-heading"><div><h1>게임 도감</h1></div></div>
    {loading && <p className="loading-line" role="status">도감을 불러오는 중…</p>}
    {error && <div className="error-box" role="alert"><p>{error}</p><button className="button" onClick={onRetry}>도감 다시 불러오기</button></div>}
    {catalog && <><div className="catalog-tabs" role="group" aria-label="도감 분류">{(Object.keys(labels) as Category[]).map(key => <button className="button" key={key} aria-pressed={category === key} onClick={() => { setCategory(key); setSelected(null); setLimit(60); }}>{labels[key]} <span>{catalog[key].length}</span></button>)}</div>
      <label className="search-input dictionary-search"><Icon name="search" /><input type="search" maxLength={160} aria-label="도감 검색" placeholder={`${labels[category]} 이름 검색`} value={search} onChange={event => { setSearch(event.target.value); setLimit(60); }} /></label>
      {search && entries.length > 0 && <div className="dictionary-result-heading"><span>검색 결과 {entries.length}개</span></div>}
      {!entries.length && <div className="empty-state"><Icon name="search" size={32} /><h2>검색 결과가 없어요</h2>{search && <button className="button" onClick={() => setSearch('')}>검색 지우기</button>}</div>}
      <div className={`dictionary-grid ${category === 'augments' ? 'with-description' : ''}`} data-category={category}>{entries.slice(0, limit).map(entry => {
        const value = entry as CatalogEntry & { cost?: number | null; description?: string | null };
        const description = plainDescription(value.description);
        return <button className="dictionary-entry" key={entry.id} onClick={() => setSelected(value)}><Portrait entry={entry} variant={category === 'champions' ? 'splash' : 'square'} releaseId={catalog.releaseId} /><span><strong>{entry.name}</strong>{category === 'champions' && (entry as Champion).cost != null && <small>{(entry as Champion).cost}코스트</small>}{category === 'augments' && description && <small>{description.length > 160 ? `${Array.from(description).slice(0, 160).join('')}…` : description}</small>}</span><Icon name="arrow" size={16} /></button>;
      })}</div>
      {entries.length > limit && <div className="load-more"><button className="button" onClick={() => setLimit(value => value + 60)}>다음 항목 더 보기 · {entries.length - limit}개 남음</button></div>}
      <p className="source-updated">{catalog.source}</p>
    </>}
    {selected && <Modal title={selected.name} onClose={() => setSelected(null)}><div className="dictionary-detail" data-category={category}><Portrait entry={selected} variant={category === 'champions' ? 'splash' : 'square'} releaseId={catalog?.releaseId} />{category === 'champions' && selected.cost != null && <p>{selected.cost}코스트</p>}</div>{category === 'augments' && <p className="dictionary-description">{plainDescription(selected.description) || '증강 설명이 없어요.'}</p>}<div className="modal-actions"><button className="button" onClick={() => setSelected(null)}>닫기</button></div></Modal>}
  </main>;
}
