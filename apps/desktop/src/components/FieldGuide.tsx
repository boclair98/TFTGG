import { GuidePivot, type PivotCompare, type PivotDraft } from './GuidePivot';
import type { DeckInput } from '../types';
import { useEffect, useRef, useState } from 'react';
import library from '../guide-library.json';
import { guideBoard } from '../example-placement';
import { champions, items, itemExample, name, overheadGear, recipes, similarGuides, guideTitle, type GuideFocus, type GuideInfo } from '../guide-index';
import { Board } from './Board';
import { Portrait } from './Portrait';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { TeamCode, teamCode } from './TeamCode';
import { ShopPlan } from './ShopPlan';
import { LevelGuide } from './LevelGuide';
import { Bookmark } from './GuideCards';

export const targetKey = 'tftgg.play.' + library.catalog.releaseId;
const stateKey = (id:string) => targetKey + '.' + id;
function readState(guide:GuideInfo, initialFocus?:GuideFocus) {
  const {deck,steps} = guide;
  const example = initialFocus ?? itemExample(guide,'');
  const focus = String(deck.unitIds.indexOf(example?.champion ?? deck.unitIds[0]));
  const fresh = {size:initialFocus?.opening ? 4 : steps.length,mirrored:false,focus,item:example?.item};
  try {
    const value = JSON.parse(localStorage.getItem(stateKey(deck.id)) ?? 'null');
    if (initialFocus) return {...fresh, mirrored:value?.mirrored === true};
    if (Number.isInteger(value?.size) && value.size >= Math.min(4,steps.length) && value.size <= steps.length &&
        steps.slice(0,value.size).some(u=>u.instanceId === value.focus)) {
      const item = guide.gear.find(e=>e.item === value.item)?.item;
      return {size:Number(value.size), mirrored:value.mirrored === true, focus:String(value.focus),item};
    }
  } catch { /* Invalid or unavailable storage falls back to full board. */ }
  return fresh;
}

export function FieldGuide({guide, initialFocus, compare, pivotDraft, priorGuide, onBack, onPopout, onEdit, recommend, onCodeCopied, saved, onSave, playing, onPlay,onPracticeLevel}:{
  onPracticeLevel?:(lesson:import('../coach').Lesson)=>void;
  playing:boolean; onPlay?:(target:GuideFocus)=>void;
  saved:boolean; onSave?:()=>void;
  onEdit?:(deck:DeckInput)=>void; recommend?:boolean; onCodeCopied?:()=>void;
  guide:GuideInfo; initialFocus?:GuideFocus; compare:PivotCompare; pivotDraft?:PivotDraft; priorGuide:string; onBack:()=>void; onPopout?:(level:number)=>void;
}) {
  const {deck, steps} = guide;
  const [alternatives] = useState(()=>similarGuides(deck));
  const total = steps.length;
  const [initial] = useState(() => readState(guide,initialFocus));
  const [view, setView] = useState(initial);
  const [change,describe] = useState('');
  const [notice, report] = useState('');
  const [chooseGear, setChooseGear] = useState(false);
  const [showLevels,setShowLevels] = useState(false);
  const initialized=useRef(false);
  useEffect(()=>{
    if (!initialFocus || initialized.current) return;
    initialized.current=true;
    try {
      localStorage.setItem(stateKey(deck.id),JSON.stringify(initial));
      localStorage.setItem(targetKey,deck.id);
    } catch { report('이 창에서만 변경돼요.'); }
  },[deck.id,initialFocus,initial]);
  useEffect(()=>{
    // A passive window can read the chosen deck before the opening size and
    // wearer have been saved. Follow that deck only, until the first interaction.
    if (initialFocus || !new URLSearchParams(location.search).has('auto')) return;
    function stop() {
      window.removeEventListener('storage',resume);
      window.removeEventListener('pointerdown',stop,true);
      window.removeEventListener('keydown',stop,true);
    }
    function resume(event?:StorageEvent) {
      if (!event || event.key===stateKey(deck.id)) setView(readState(guide));
    }
    window.addEventListener('storage',resume);
    window.addEventListener('pointerdown',stop,true);
    window.addEventListener('keydown',stop,true);
    resume();
    return stop;
  },[deck.id,guide,initialFocus]);
  const units = guideBoard(steps, view.size, view.mirrored);
  const selected = units.find(u => u.instanceId === view.focus) ?? units[0];
  const unit = champions.get(selected.characterId)!;
  const typical = guide.lineup.find(s=>s.id===unit.id)?.typical;
  const boardUnits = units.map(u=>{
    const slot = guide.lineup.find(s=>s.id === u.characterId)!;
    const target = selected === u ? {champion:unit.id,item:view.item} : undefined;
    return {...u,itemIds:overheadGear(slot,target).map(e=>e.item)};
  });
  const gear = guide.gear.filter(entry => entry.champion === unit.id)
    .sort((a,b)=>Number(b.item === view.item) - Number(a.item === view.item));
  const compactItem = gear[0] && items.get(gear[0].item);
  const preferred = {champion:unit.id,item:compactItem?.id};
  const compactParts = compactItem && recipes.get(compactItem.id);
  const other = units.find(u=>deck.equipment.some(e=>e.champion === u.characterId));
  const duplicate = deck.unitIds.indexOf(unit.id) !== deck.unitIds.lastIndexOf(unit.id);
  const row = ['앞줄','앞에서 두 번째 줄','뒤에서 두 번째 줄','뒷줄'][Math.floor(selected.cell! / 7)];
  const next = steps[view.size];
  function update(patch:Partial<typeof view>) {
    if (patch.size && patch.size!==view.size) {
      const from=Math.min(view.size,patch.size);
      const changed=steps.slice(from,Math.max(view.size,patch.size)).map(u=>name(u.characterId));
      describe((patch.size>view.size?'합류 · ':'제외 · ')+changed.join(', '));
    } else describe('');
    const updated = {...view,...patch};
    setView(updated);
    try { localStorage.setItem(stateKey(deck.id),JSON.stringify(updated)); }
    catch { report('이 창에서만 변경돼요.'); }
  }
  function resize(size:number) {
    const visible = steps.slice(0,size);
    const focus = (size>view.size ? visible.at(-1) : visible.find(u => u.instanceId === selected.instanceId)) ??
      visible.find(u => deck.equipment.some(e => e.champion === u.characterId)) ?? visible[0];
    update({size,focus:focus.instanceId,item:focus.instanceId===view.focus ? view.item : undefined});
  }
  function start() {
    try {
      localStorage.setItem(stateKey(deck.id),JSON.stringify(view));
      localStorage.setItem(targetKey,deck.id);
    }
    catch { report('다음 실행에 이 덱을 기억할 수 없어요.'); }
    onPopout?.(7);
  }
  const gearRows = gear.map(entry => {
    const item = items.get(entry.item)!;
    const pair = recipes.get(item.id);
    const chosen = view.item===entry.item;
    return <button type="button" className="guide-gear" data-recipe={!!pair} data-chosen={chosen}
      key={entry.item} aria-pressed={chosen} onClick={()=>{
        update({item:entry.item});
        setChooseGear(false);
      }}>
      <Portrait entry={item} eager/>
      <span><strong>{item.name}</strong>
        {pair ? <span className="first-parts">{pair.map((id, i) =>
          <span key={i}>{i === 1 && '+ '}<Portrait entry={items.get(id)} eager/>{items.get(id)!.name}</span>)}</span>
          : <span className="first-parts">{item.id.startsWith('DA_Component_') ? '재료 아이템' : '기본 재료 조합 정보 없음'}</span>}
      </span>
      <small>착용 {entry.count}회</small>
    </button>;
  });
  return <main className="beginner library-detail">
    <header className="field-heading">
      <button className="button back-guide" onClick={onBack}><Icon name="arrow" size={16}/>{recommend?'추천 결과':'전체 덱'}</button>
      {priorGuide && <button className="button" onClick={()=>compare(priorGuide)}><Icon name="undo" size={16}/>이전 덱</button>}
      <div><h1>{guideTitle(guide)}</h1><p>완성 {total}명 · 한국 랭크 기록 {deck.sampleBoards}회{onPopout && !notice && <span className="auto-guide-hint"> · 게임 감지 시 이 덱 열기</span>}</p></div>
      <div className="field-actions">
        {onSave && <button className="button save-guide" aria-pressed={saved} aria-label="즐겨찾기" title={saved?'즐겨찾기 해제':'즐겨찾기'} onClick={onSave}>
          <Bookmark active={saved}/><span>{saved?'저장됨':'즐겨찾기'}</span>
        </button>}
        {onPopout && <button className={teamCode(deck.unitIds) ? 'button' : 'button primary'} aria-label="작은 창으로 보기" onClick={start}><Icon name="external"/><span>작은 창<span className="popout-suffix">으로 보기</span></span></button>}
        {onPlay && <button className="button play-guide" onClick={()=>onPlay(preferred)}>
          {playing?'한 판 이어하기':'이 덱으로 한 판'}<Icon name="arrow" size={16}/>
        </button>}
        <TeamCode deck={deck} start={onPopout && start} onCopied={onCodeCopied}/>
      </div>
    </header>
    {showLevels && <LevelGuide id={deck.id} preferred={preferred} initialLevel={4} onClose={()=>setShowLevels(false)}
      onPractice={onPracticeLevel} readOnly={!onPracticeLevel}/>}
    {!teamCode(deck.unitIds) && <p className="no-team-code">이 조합은 팀 코드가 확인되지 않아 배치와 장비만 보여 드려요.</p>}
    {notice && <p role="alert">{notice}</p>}
    {onPopout && <GuidePivot current={deck.id} roster={units.map(u=>u.characterId)} compare={compare} draft={pivotDraft}/>}
    <ShopPlan guide={guide} selected={unit.id} next={next?.characterId} opening={view.size===4 && !!guide.easyStart}/>
    <div className="guide-columns">
      <section className="field-layout">
        <div className="guide-panel first-field">
        <div className="field-tools">
          <h2 aria-live="polite">{change || (view.size < total && !(guide.easyStart && view.size===4) ? '완성 덱 일부 배치' : '배치 예시')}</h2>
          <button className="flip-field" aria-pressed={view.mirrored} onClick={()=>update({mirrored:!view.mirrored})}>
            <Icon name="mirror" size={17}/>좌우 반전{view.mirrored && <Icon name="check" size={14}/>}
          </button>
        </div>
        {total > 4 && <div className="field-steps" role="group" aria-label="예시 인원">
          {steps.map((_,i)=>i<3 ? null :
            <button key={i} aria-pressed={i+1 === view.size} onClick={()=>resize(i+1)}
              aria-label={i+1 === total ? '완성 ' + total + '명' : (i+1) + '명'}>
              {i+1 === total ? '완성' : i+1 + '명'}</button>)}
        </div>}
        {view.size === 4 && guide.easyStart && <div className="first-purchases">
          <strong>상점에서 이 4명을 찾아보세요</strong>
          {['앞줄','뒷줄'].map((label,i)=><div key={label}>
            <b>{label}</b>
            {units.filter(u=>Number(u.cell! >= 14)===i).map(u=>
              <span key={u.instanceId}>{name(u.characterId)} <small>{champions.get(u.characterId)?.cost}골드</small></span>)}
          </div>)}
        </div>}
        {compactItem ? <button className="quick-item" aria-haspopup="dialog" onClick={()=>setChooseGear(true)}>
          <Portrait entry={compactItem} eager/>
          <span aria-live="polite"><strong>{name(unit.id)} · {compactItem.name}</strong>
            {compactParts ? <span className="first-parts">{compactParts.map((id,i)=>
              <span key={i}>{i===1 && '+ '}<Portrait entry={items.get(id)} eager/>{items.get(id)!.name}</span>)}</span>
              : <span className="first-parts">장비 기록 보기</span>}
          </span>
          <Icon name="chevron" size={16}/>
        </button> : <div className="quick-item" aria-live="polite">
          <Portrait entry={unit} eager/><span>{name(unit.id)} · 이 덱에서 장비 기록이 없어요.</span>
        </div>}
        {chooseGear && <Modal title={name(unit.id)+' 장비와 조합법'} className="gear-picker" onClose={()=>setChooseGear(false)}>
          <p className="muted">장비를 누르면 배치판에서 확인할 수 있어요.</p>
          {gearRows}
        </Modal>}
        <Board units={boardUnits} champions={champions} items={items} selectedId={selected.instanceId}
          onEquipment={(u,item)=>update({focus:u.instanceId,item})}
          readonly beginner onCell={cell => {
            const found = units.find(u => u.cell === cell);
            if (found) update({focus:found.instanceId,item:undefined});
          }}/>
        <div className="field-caption">
          {next ? <button className="field-next" onClick={()=>update({size:view.size+1,focus:next.instanceId,item:undefined})}>
            <Portrait entry={champions.get(next.characterId)} eager/>{name(next.characterId)} 추가
            <small>{champions.get(next.characterId)?.cost}골드 · {next.cell! < 14 ? '앞쪽' : '뒤쪽'}</small><Icon name="arrow" size={15}/>
          </button> : <span>{boardUnits.some(u=>u.itemIds.length) ? '장비를 눌러 조합법 보기' : '기물을 눌러 위치 보기'}</span>}
          <span>{view.size} / {total}명</span>
        </div>
        {guide.supported && total>=6 && <button className="button level-entry" onClick={()=>setShowLevels(true)}>
          <Icon name="board" size={16}/>레벨별 빌드업<Icon name="arrow" size={16}/>
        </button>}
        </div>
        <section className="guide-panel stage-plan" aria-label="단계별 구매와 배치">
          <h3>단계별 예시 · 합류하는 기물</h3>
          <p>완성 덱을 비용과 해금 조건 기준으로 나눈 참고 순서예요.</p>
          {[...new Set([Math.min(4,total),Math.min(6,total),total])].map((size,i,limits)=>{
            const additions=steps.slice(limits[i-1] ?? 0,size);
            return <button key={size} aria-pressed={view.size===size} onClick={event=>{
              resize(size);
              event.currentTarget.closest('.field-layout')?.querySelector('.first-field')?.scrollIntoView({block:'nearest'});
            }}>
              <strong>{size===total?'완성':i===0?'초반':'중반'} {size}명 배치</strong>
              {['앞쪽','뒤쪽'].map((label,side)=>{
                const group=additions.filter(u=>Number(u.cell!>=14)===side);
                const merged = [...group.reduce((map,u)=>{
                  map.set(u.characterId,(map.get(u.characterId) ?? 0)+1);
                  return map;
                }, new Map<string,number>()).entries()];
                return merged.length>0 && <span key={label}><b>{label}</b>{merged.map(([id,count])=>{
                  const cost=champions.get(id)?.cost;
                  const gate=guide.gates.find(g=>g.id===id);
                  return <span key={id}>{name(id)}{count>1 && ` ×${count}`} {cost!=null && `${cost}골드`}{gate && (gate.disputed?' · 확인 필요':' · 해금 필요')}</span>;
                })}</span>;
              })}
            </button>;
          })}
        </section>
        {onEdit && <button className="button" onClick={()=>onEdit({
          name:guideTitle(guide),releaseId:library.catalog.releaseId,notes:'',units
        })}><Icon name="board" size={16}/>현재 배치로 팀 빌더 열기</button>}
        {alternatives.length > 0 && <details className="guide-panel guide-variants">
          <summary>{alternatives[0].swap?'한 명 교체 예시':'비슷한 덱 비교'} · 완성 {total}명 기준<Icon name="chevron" size={16}/></summary>
          {alternatives.map(({guide:g, common, out, add,swap})=>
            <button type="button" key={g.deck.id} onClick={()=>compare(g.deck.id,swap?{champion:add[0]}:undefined)} data-alternative={g.deck.id}>
              <Portrait entry={champions.get(add[0] ?? g.leads[0])} eager/>
              <span>
                <strong>{guideTitle(g)} · {g.steps.length}명</strong> <b>{common}명 유지</b>
                  <span>{swap ? <em data-add>{name(out[0])} → {name(add[0])} · 관측 {g.deck.sampleBoards}회</em> : <>
                    {out.length > 0 && <em>제외 {out.map(name).join(', ')}</em>}
                    {add.length > 0 && <em data-add>추가 {add.map(name).join(', ')}</em>}</>}</span>
              </span>
              <Icon name="arrow" size={16}/>
            </button>)}
        </details>}
      </section>
      <section className="guide-panel field-items">
        <div className="first-unit" aria-live="polite">
          <Portrait entry={unit} variant="splash" eager />
          <div><h3>{name(unit.id)} {unit.cost != null && <span>{unit.cost}골드</span>}</h3>
          <p>{row} · 왼쪽에서 {selected.cell! % 7 + 1}번째</p></div>
        </div>
        {typical && <div className="unit-stars">
          <b>최종 {typical.starLevel}성 기록</b> · {deck.sampleBoards}판 중 {typical.instances}판
          {[2,3].includes(typical.starLevel) && <span>같은 1성 {typical.starLevel===3 ? '9' : '3'}명 기준</span>}
        </div>}
        <h3 className="guide-gear-title">{name(unit.id)} 장비와 조합법</h3>
        {duplicate && <p className="muted">같은 이름의 기물은 장착 기록을 합쳐 보여요.</p>}
        {!gear.length && <div className="no-gear"><p>이 조합에서 확인한 장비가 없어요.</p>
          {other && <button className="button" onClick={()=>update({focus:other.instanceId})}>{name(other.characterId)} 장비 보기</button>}</div>}
        {gearRows}
      </section>
    </div>
  </main>;
}
