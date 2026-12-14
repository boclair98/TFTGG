import { useId, useState } from 'react';
import { champions, starts, guideTitle, itemExample, items, name, recipes, overheadGear, type GuideFocus, type GuideInfo } from '../guide-index';
import { Portrait } from './Portrait';
import { Icon } from './Icon';

function Starlight() {
  return <span className="pick-lights" aria-hidden="true"><i/><i/><i/></span>;
}

function Bookmark({active}: {active:boolean}) {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1Z" />
  </svg>;
}

export function GuideShortcuts({show}:{show:(id:string, target?:GuideFocus)=>void}) {
  return <section className="guide-shortcuts opening-picks" aria-label="첫 배치 고르기">
    <button type="button" className="guide-pick pick-starter" data-pick="starter" onClick={()=>show('starter')}>
      <Portrait entry={champions.get('DA_Gnar19')} variant="splash" eager hideFallback/>
      <Starlight/>
      <span className="pick-label">입문 예시<span>· 해금 없이 7명 완성</span></span>
      <strong>두 명부터 차근차근</strong>
      <span className="pick-copy">앞줄 올라프 · 뒷줄 나르</span>
      <span className="pick-start">
        <span className="opening-faces"><Portrait entry={champions.get('DA_Olaf19')} eager/><Portrait entry={champions.get('DA_Gnar19')} eager/></span>
        <span>2명부터 시작 <Icon name="arrow" size={16}/></span>
      </span>
    </button>
    {starts.map(({guide,champion,item,title,color,trait})=>
      <button key={guide.deck.id} type="button" className={'guide-pick pick-'+color} data-pick={guide.deck.id}
        onClick={()=>show(guide.deck.id,{champion,item,opening:true})}>
        <Portrait entry={champions.get(champion)} variant="splash" eager hideFallback/>
        <Starlight/>
        <span className="pick-label">{trait}<span>· 완성 {guide.steps.length}명</span></span>
        <strong>{title}</strong>
        <span className="pick-copy"><Portrait entry={items.get(item)} eager/>{name(champion)} · {items.get(item)!.name}</span>
        <span className="pick-start">
          <span className="opening-faces" aria-hidden="true">{guide.steps.slice(0,4).map(u=>
            <Portrait key={u.characterId} entry={champions.get(u.characterId)} eager/>)}</span>
          <span>4명부터 시작 <Icon name="arrow" size={16}/></span>
        </span>
      </button>)}
  </section>;
}

function Lineup({guide,highlight}: {guide: GuideInfo; highlight?: GuideFocus}) {
  return <span className="observed-lineup">
    {guide.lineup.map((slot,i)=>{
      const {id,typical}=slot;
      const match = highlight?.champion === id;
      const equipment = overheadGear(slot,highlight);
      const unit = champions.get(id)!;
      const hint = [
        unit.name + (unit.cost ? ' · ' + unit.cost + '골드' : ''),
        typical && '가장 많이 본 성급 ' + typical.starLevel + '성 (' + typical.instances + '회)',
        ...equipment.map(e=>items.get(e.item)!.name + ' ' + e.count + '회'),
      ].filter(Boolean).join('\n');
      return <span key={i} className="lineup-hero" title={hint} data-champion={id} data-cost={unit.cost} data-match={match}>
        <span className="lineup-gear">{equipment.map(e=>
          <span key={e.item} data-gear={e.item} title={unit.name+' · '+items.get(e.item)!.name}>
            <Portrait entry={items.get(e.item)} hideFallback/>
          </span>)}</span>
        <span className="lineup-face">
          <Portrait entry={unit}/>
        </span>
        <span className="lineup-name">{unit.name}</span>
      </span>;
    })}
  </span>;
}

type CardProps = {
  guide: GuideInfo;
  focus?: GuideFocus;
  saved: boolean;
  onSave: () => void;
  onOpen: (target?:GuideFocus) => void;
};

export function GuideCard({guide,focus,saved,onSave,onOpen}: CardProps) {
  const { deck, topFour, average, steps, groups, gates } = guide;
  const locks = gates.filter(g=>!g.disputed).length;
  const title = guideTitle(guide);
  const example = focus ? guide.gear.find(e=>e.champion === focus.champion && e.item === focus.item) : itemExample(guide,'');
  const pair = example && recipes.get(example.item);
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const count = deck.sampleBoards;
  return <article className="guide-record" data-cost={champions.get(guide.leads[0])?.cost}>
    <button type="button" className="guide-result" data-guide={deck.id} aria-label={title+' '+steps.length+'명 공략 보기'}
      aria-describedby={panelId+'-label'} onClick={(event)=>{
        const target = event.target as HTMLElement;
        const champion = target.closest<HTMLElement>('[data-champion]')?.dataset.champion;
        const item = target.closest<HTMLElement>('[data-gear]')?.dataset.gear;
        onOpen(champion && item ? {champion,item} : focus);
      }}>
      <span id={panelId+'-label'} hidden>{steps.map(u=>name(u.characterId)).join(', ')}. 기록 {count}회. {example && name(example.champion)+' 장비 예시 '+items.get(example.item)?.name}</span>
      <span className="composition-title">
        <strong>{title}</strong>
        <span className="composition-tags"><span><Icon name="board" size={13}/>{steps.length}명</span>
          {groups.slice(0,2).map(g=><span key={g.label}>{g.label} {g.count}</span>)}</span>
        {!focus && steps.length >= 2 && steps.slice(0,2).every(u=>!gates.some(g=>g.id===u.characterId) && (champions.get(u.characterId)?.cost ?? 99) <= 2) &&
          steps[0].cell! < 14 !== (steps[1].cell! < 14) &&
          <span className="opening-pair">{steps.slice(0,2).sort((a,b)=>a.cell!-b.cell!).map((u,i)=>
            <span key={u.instanceId}><b>{i ? '뒷줄' : '앞줄'}</b> {name(u.characterId)}</span>)}</span>}
        {(focus || !guide.gear.length) && <span className="composition-item">{example ?
          <><Portrait entry={items.get(example.item)}/>{items.get(example.item)!.name}
          {focus && <b>→ {name(example.champion)}</b>}</> : (focus ? name(focus.champion)+' ' : '')+'장비 기록 없음'}</span>}
      </span>
      <Lineup guide={guide} highlight={focus}/>
      <span className="composition-stats shop-stats">
        <span><span>관측</span><b>{count}회</b></span>
        <span><span>상점 조건</span><b>{locks ? '해금 '+locks+'명' : !guide.supported || gates.length ? '확인 필요' : '해금 없음'}</b>
          {gates.some(g=>g.disputed) && locks>0 && <small>추가 확인 필요</small>}</span>
      </span>
    </button>
    <div className="row-actions">
      <button type="button" className="icon-button" title={saved ? '즐겨찾기 해제' : '즐겨찾기'} aria-label={title+' 즐겨찾기'} aria-pressed={saved} onClick={onSave}>
        <Bookmark active={saved}/>
      </button>
      <button type="button" className="icon-button" aria-label={title+' 요약 '+(expanded ? '접기':'펼치기')} title={expanded ? '요약 접기':'배치와 장비 요약'}
        aria-expanded={expanded} aria-controls={panelId} onClick={()=>setExpanded(!expanded)}><Icon name="chevron" size={19}/></button>
    </div>
    <div className="row-notes" id={panelId} hidden={!expanded}>
      {expanded && <>
        <div>
          <h3>{Math.min(steps.length,4)}명 배치 예시</h3>
          <p>최종 기록 {count}회 · {count>1 ? '평균 '+average.toFixed(2)+'등 · 4위 이내 '+topFour+'회' : average+'등'}</p>
          {['앞쪽','뒤쪽'].map((label,i)=>{
            const group = steps.slice(0,4).filter(s=>Number(s.cell! >= 14) === i);
            return group.length ? <p key={label}><em>{label}</em>{group.map(s=>name(s.characterId)).join(' · ')}</p> : null;
          })}
        </div>
        <div>
          <h3>{example ? name(example.champion)+' 장비 예시' : '장비 기록 없음'}</h3>
          {example && <p><Portrait entry={items.get(example.item)}/>{items.get(example.item)?.name}
            <span>{example.count}회 착용</span></p>}
          {pair && <p className="row-pair">{pair.map((id,i)=>
            <span key={i}>{i > 0 && '+ '}<Portrait entry={items.get(id)}/>{items.get(id)!.name}</span>)}</p>}
        </div>
        <button type="button" className="button" onClick={()=>onOpen(focus ?? example)}>전체 공략 보기<Icon name="arrow" size={16}/></button>
      </>}
    </div>
  </article>;
}
