import { useState } from 'react';
import type { Catalog, DeckUnit } from '../types';
import { MAX_ITEMS } from '../model';
import { Portrait } from './Portrait';
import { Icon } from './Icon';

export function UnitEditor({ catalog, unit, pendingChampionId, onPatch, onRemove, onAddBench, onCancel, onDuplicate, readonly = false }:
  { catalog: Catalog; unit?: DeckUnit; pendingChampionId?: string | null;
    onPatch: (patch: Partial<DeckUnit>) => void; onRemove: () => void; onAddBench: () => void; onCancel: () => void; onDuplicate?: () => void; readonly?: boolean }) {
  const [itemSearch, setItemSearch] = useState(''); const [selectedItem, setSelectedItem] = useState('');
  const champion = catalog.champions.find(entry => entry.id === (unit?.characterId || pendingChampionId));
  const matches = catalog.items.filter(entry => `${entry.name} ${entry.id}`.toLocaleLowerCase().includes(itemSearch.toLocaleLowerCase()));
  return <section className={`panel unit-editor ${unit || pendingChampionId ? 'has-selection' : 'is-empty'}`} aria-label="선택 기물 편집">
    <header className="panel-title"><h2>기물 편집</h2>{readonly && <span className="tiny-label">읽기 전용</span>}</header>
    {!unit && !pendingChampionId ? <div className="editor-empty"><h3>기물을 선택해 주세요</h3></div> : <>
      <div className="unit-heading"><Portrait entry={champion} variant="splash" releaseId={catalog.releaseId} /><div><h3>{champion?.name || '이름 미확인 기물'}</h3><span className="muted">{champion?.cost != null ? `${champion.cost}코스트` : '비용 미확인'}{unit ? ` · ${unit.cell === null ? '준비 영역' : `${Math.floor(unit.cell / 7) + 1}행 ${unit.cell % 7 + 1}열`}` : ''}</span></div></div>
      {!unit ? <div className="stack"><p className="muted">빈칸을 눌러 배치하세요.</p><button className="button" onClick={onAddBench}><Icon name="plus" />준비 영역에 추가</button><button className="button ghost" onClick={onCancel}>선택 취소</button></div> : <>
        <fieldset className="star-field"><legend>별 단계</legend><div className="segmented">{[1, 2, 3, 4].map(star => <button key={star} type="button" aria-pressed={unit.starLevel === star} onClick={() => onPatch({ starLevel: star })} disabled={readonly}>{star}성</button>)}</div></fieldset>
        <div className="editor-section-heading"><h3>장비</h3><span className="muted">{unit.itemIds.length}개</span></div>
        {unit.itemIds.length ? <ul className="equipped-items">{unit.itemIds.map((id, index) => {
          const item = catalog.items.find(entry => entry.id === id);
          return <li key={`${id}-${index}`}><Portrait entry={item} /><span>{item?.name || '이름 미확인 장비'}</span>{!readonly && <button className="icon-button" aria-label={`${item?.name || '이름 미확인 장비'} ${index + 1}번째 장비 해제`} onClick={() => onPatch({ itemIds: unit.itemIds.filter((_, i) => i !== index) })}><Icon name="close" size={14} /></button>}</li>;
        })}</ul> : <p className="muted small">장비 없음</p>}
        {!readonly && <div className="item-picker"><label htmlFor="item-search">장비 검색</label><input id="item-search" type="search" placeholder="장비 이름 검색" value={itemSearch} onChange={event => { setItemSearch(event.target.value); setSelectedItem(''); }} />
          <label className="sr-only" htmlFor="item-select">추가할 장비</label><select id="item-select" value={selectedItem} onChange={event => setSelectedItem(event.target.value)}><option value="">장비를 선택하세요 ({matches.length})</option>{matches.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select>
          <button className="button" disabled={!selectedItem || unit.itemIds.length >= MAX_ITEMS} onClick={() => { onPatch({ itemIds: [...unit.itemIds, selectedItem] }); setSelectedItem(''); }}><Icon name="plus" size={16} />장비 추가</button>
        </div>}
        {!readonly && <div className="unit-actions">{onDuplicate && <button className="button ghost" onClick={onDuplicate}><Icon name="copy" size={16} />준비 영역에 복제</button>}{unit.cell !== null && <button className="button ghost" onClick={() => onPatch({ cell: null })}>준비 영역으로 이동</button>}<button className="button danger-text" onClick={onRemove}><Icon name="trash" size={16} />기물 삭제</button></div>}
      </>}
    </>}
  </section>;
}
