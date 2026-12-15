import { useId, useRef, useState } from 'react';
import { champions, items, matchesTerm, name, normalize } from '../guide-index';
import { pivotChampions, pivotItems } from '../pivot';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { Portrait } from './Portrait';

type Kind = 'champion' | 'item';
const choices = {
  champion: [...champions.keys()].map(id => ({
    id, label: name(id), entry: champions.get(id)!, available: pivotChampions.has(id),
  })),
  item: [...items.values()].filter(item => !item.id.startsWith('DA_Component_') && pivotItems.has(item.id))
    .map(entry => ({ id: entry.id, label: entry.name, entry, available: true })),
};
const shortcuts = {
  champion: ['DA_Kaisa19', 'DA_Yone19', 'DA_Zac19', 'DA_Gragas19', 'DA_Seraphine19_Indie'],
  item: ['DA_GuinsoosRageblade', 'DA_GargoyleStoneplate', 'DA_SpiritVisage', 'DA_SpearOfShojin', 'DA_Deathblade'],
};
const shortNames: Record<string,string> = {
  DA_GuinsoosRageblade: '구인수', DA_GargoyleStoneplate: '가고일',
  DA_SpearOfShojin: '쇼진',
};
const costs = [...new Set(choices.champion.filter(c => c.available).map(c => c.entry.cost))].sort((a,b) => a-b);

type Props = {
  kind: Kind;
  excluded: string[];
  query: string;
  onSearch: (value:string) => void;
  onAdd: (id:string) => void;
  quick: boolean;
  compact?: boolean;
};

export function PickSearch({kind, excluded, query, onSearch, onAdd, quick, compact}: Props) {
  const [browse, setBrowse] = useState(false);
  const [cost, setCost] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const matches = useRef<HTMLDivElement>(null);
  const listId = useId();
  const isChampion = kind === 'champion';
  const title = isChampion ? '챔피언' : '완성 아이템';
  const term = normalize(query);
  const pool = choices[kind].filter(c => !excluded.includes(c.id));
  const found = term ? pool.filter(c => matchesTerm(c.label,term))
    .sort((a,b) => Number(b.available) - Number(a.available) ||
      Number(normalize(b.label)===term) - Number(normalize(a.label)===term)) : [];
  const first = found[0];
  const gallery = browse ? pool.filter(c => c.available && (!cost || champions.get(c.id)?.cost === cost))
    .sort((a,b)=>a.label.localeCompare(b.label,'ko')) : [];
  const quickChoices = shortcuts[kind].flatMap(id => pool.filter(c => c.id===id && c.available));
  const emptyText = isChampion ? '추가할 기물이 없어요.' : '추가할 장비 기록이 없어요.';

  function pick(id:string) {
    setBrowse(false);
    onAdd(id);
  }
  return <div className="pick-search" data-kind={kind}>
    {!compact && <div className="pivot-label">
      <strong>{title}</strong>
      <button aria-haspopup="dialog" aria-label={title+' 전체 보기'} onClick={() => {setCost(0); setBrowse(true)}}>
        전체 보기<Icon name="chevron" size={14}/>
      </button>
    </div>}
    <div className="pick-field">
      <Icon name="search"/>
      <input ref={field} type="search" autoComplete="off" enterKeyHint="search"
        placeholder={isChampion ? '챔피언 검색' : '완성 아이템 검색'}
        aria-label={isChampion ? '다른 기물 추가' : '완성 아이템 추가'} aria-controls={term ? listId : undefined}
        value={query} onChange={e=>onSearch(e.target.value)} onKeyDown={e=>{
          if (e.nativeEvent.isComposing || !term) return;
          if (e.key==='ArrowDown') {
            e.preventDefault();
            matches.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus();
          }
          if (e.key==='Escape') { e.stopPropagation(); onSearch(''); }
          if (e.key==='Enter' && first?.available && (found.length===1 || normalize(first.label)===term)) {
            e.preventDefault();
            pick(first.id);
          }
        }}/>
      {!compact && !query && <span>초성 검색</span>}
    </div>
    {term ? <div className="pivot-members pick-matches" ref={matches} id={listId} onKeyDown={e=>{
      if (e.key==='Escape') { e.stopPropagation(); onSearch(''); field.current?.focus(); }
      if (!['ArrowUp','ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
      const index = buttons.indexOf(e.target as HTMLButtonElement) + (e.key==='ArrowDown' ? 1 : -1);
      (buttons[index] ?? field.current)?.focus();
    }}>
      <span role="status" className={found.length ? 'sr-only' : ''}>{found.length ? '검색 결과 '+found.length+'개' : emptyText}</span>
      {found.map(c=><button key={c.id} disabled={!c.available} onClick={e=>{
        if (!e.detail) field.current?.focus();
        pick(c.id);
      }}><Portrait entry={c.entry}/>{c.label} {c.available ? '+' : '· 기록 없음'}</button>)}
    </div> : quick && <div className="pick-quick">
      {quickChoices.map(c=><button key={c.id} aria-label={c.label+' 빠른 선택'} title={c.label} onClick={()=>pick(c.id)}>
        <Portrait entry={c.entry} eager/><span>{shortNames[c.id] ?? c.label}</span>
      </button>)}
    </div>}
    {browse && <Modal title={title+' 선택'} wide className="pick-browser" onClose={()=>setBrowse(false)}>
      {isChampion && <div className="pick-costs" role="group" aria-label="비용별 보기">
        {[0,...costs].map(value=><button key={value} aria-pressed={cost===value} onClick={()=>setCost(value)}>
          {value ? value+'골드' : '전체'}</button>)}
      </div>}
      <div className="pick-gallery" data-kind={kind}>
        {gallery.map(c=><button key={c.id} onClick={()=>pick(c.id)}>
          <Portrait entry={c.entry}/>{c.label}
        </button>)}
      </div>
      {!gallery.length && <p role="status">{emptyText}</p>}
    </Modal>}
  </div>;
}
