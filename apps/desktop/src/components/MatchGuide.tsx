import { useState } from 'react';
import { champions, items, name, recipes } from '../guide-index';
import { matchBoard, matchPlan, starterStages, type Match } from '../match-plan';
import { MatchBoard } from './MatchBoard';
import { LevelGuide } from './LevelGuide';
import { MatchEnd, MatchNotes } from './MatchNotes';
import { GoldBudget } from './GoldBudget';
import { StudyContent } from './StudyBoundary';
import type { Access } from '../practice-access';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { Portrait } from './Portrait';
import { TeamCode } from './TeamCode';
import './match-guide.css';

function toggle(list:string[],id:string) {
  return list.includes(id) ? list.filter(x=>x!==id) : [...list,id];
}

type Props = {
  access:Access;
  match:Match; onUpdate:(match:Match)=>void; onBack:()=>void; onEnd:()=>void;
  onCodeCopied?:()=>void; onPopout?:(preview?:number)=>void; initialPreview?:number;
  onPracticeLevel?:(lesson:import('../coach').Lesson)=>void;
};

export function MatchGuide({match,onUpdate,onBack,onEnd,onCodeCopied,onPopout,onPracticeLevel,access,initialPreview}:Props) {
  const study=access==='ready';
  const [preview,show]=useState<number|undefined>(initialPreview);
  const {id,preferred} = match;
  const stage=study ? match.stage : preview ?? match.stage;
  const bought=study?match.bought:[];
  const crafted=study?match.crafted:[];
  const {units,sizes,title,guide,gear} = matchPlan(id,preferred)!;
  const [panel,setPanel] = useState<'board'|'gear'|'tools'|'budget'|'notes'|'end'|'levels'>();
  const [focus,select] = useState('');
  const close = ()=>setPanel(undefined);
  const visible = matchBoard({...match,stage},units,sizes[stage]);
  const remaining = visible.filter(u=>!bought.includes(u.instanceId));
  const cost = remaining.reduce((sum,u)=>sum+(champions.get(u.characterId)?.cost ?? 0),0);
  const selected = visible.find(u=>u.instanceId===focus) ?? remaining[0] ?? visible[0];
  const board = visible.map(u=>({...u,itemIds:gear.filter(e=>e.instanceId===u.instanceId).map(e=>e.item)}));
  const complete = !remaining.length && stage===sizes.length-1;
  const instruction = !study ? `${starterStages[stage].label} · ${title}` :
    !guide && stage===0 ? '이 두 명부터 사세요' : `${starterStages[stage].label} 구매 목록`;

  // Keep today's targets in place as they are checked. Only fold earlier purchases.
  const previous = visible.slice(0,sizes[stage-1] ?? 0).filter(u=>bought.includes(u.instanceId));
  const targets = visible.filter(u=>!previous.includes(u));
  function move(next:number) {
    select('');
    if (study) { show(undefined);onUpdate({...match,stage:next}); }
    else show(next);
    window.scrollTo(0,0);
  }
  function purchase(u:typeof visible[number],compact=false) {
    const unit = champions.get(u.characterId)!;
    const gate = guide?.gates.find(g=>g.id===unit.id);
    const copies = visible.filter(v=>v.characterId===unit.id);
    const checked = bought.includes(u.instanceId);
    return <button key={u.instanceId} disabled={!study} aria-pressed={study?checked:undefined} onClick={()=>{
      select(u.instanceId);
      onUpdate({...match,bought:toggle(bought,u.instanceId)});
    }}>
      <Portrait entry={unit} variant={compact?'square':'splash'} eager/>
      <span><strong>{name(unit.id)}{copies.length>1 && ` ${copies.indexOf(u)+1}`}</strong>
        <small>{u.cell!<14?'앞줄':'뒷줄'} · {unit.cost}골드{gate && (gate.disputed?' · 확인':' · 해금')}</small>
      </span>
      {study && <i>{checked && <Icon name="check" size={18}/>}</i>}
    </button>;
  }
  return <main className="beginner match-page">
    <section className="match-shop" aria-label="구매 목록">
      <header className="match-head">
        <select aria-label="한 판 단계" value={stage} onChange={e=>move(Number(e.target.value))}>
          {sizes.map((size,i)=><option key={size} value={i}>{starterStages[i].label} · {size}명</option>)}
        </select>
        <span aria-live="polite">{!study ? `예시 비용 ${cost}골드` : remaining.length ? `남은 비용 ${cost}골드` : `${visible.length}명 구매 완료`}</span>
        <button className="icon-button match-more" aria-label="한 판 메뉴" onClick={()=>setPanel('tools')}>•••</button>
      </header>
      <h1>{!guide && stage===0 && study && '입문 예시 · '}{complete ? '덱 완성!' : remaining.length ? instruction : '이번 단계 완료!'}</h1>
      <div className="match-list" data-count={targets.length} data-compact={targets.length>3}>
        {targets.map(u=>purchase(u,targets.length>3))}
      </div>
      {!!previous.length && <details className="past-buys" key={stage}>
        <summary>앞서 구매한 {previous.length}명 <Icon name="chevron" size={15}/></summary>
        <div className="match-list" data-compact="true">{previous.map(u=>purchase(u,true))}</div>
      </details>}
    </section>
    {!remaining.length && (complete ?
      <button className="button primary next-stage" onClick={()=>setPanel('end')}>한 판 종료</button> :
      <button className="button primary next-stage" onClick={()=>move(stage+1)}>
        {starterStages[stage+1].label} {sizes[stage+1]}명 보기<Icon name="arrow" size={17}/>
      </button>)}
    {remaining.length===1 && stage<sizes.length-1 &&
      <button className="match-skip" onClick={()=>move(stage+1)}>
        안 나오면 {starterStages[stage+1].label} 명단 먼저 보기<Icon name="arrow" size={15}/>
      </button>}
    <nav className="match-actions" aria-label="공략 보기">
      <button onClick={()=>setPanel('board')}><Icon name="board" size={17}/>배치 보기</button>
      {gear.length>0 && <button onClick={()=>setPanel('gear')}><Icon name="book" size={17}/>장비 보기</button>}
      <button className="match-level-link" onClick={()=>setPanel('levels')}>빌드업</button>
      <button onClick={onBack}>다른 덱<Icon name="arrow" size={16}/></button>
    </nav>
    {panel==='board' && <MatchBoard key={stage} match={match} title={title} board={board} units={units}
      guide={guide} focus={selected.instanceId} onUpdate={onUpdate} onClose={close} readOnly={!study}/>}
    {panel==='levels' && <LevelGuide id={id} preferred={preferred} initialLevel={sizes[stage]} onClose={close} onPractice={study?onPracticeLevel:undefined} readOnly={!study}/>}
    {panel==='budget' && <Modal title="골드 계산기" onClose={close}>
      <StudyContent access={access}><GoldBudget cost={cost}/></StudyContent>
    </Modal>}
    {panel==='gear' && <Modal title="장비 보기" className="match-gear" onClose={close}>
      <p>{!guide && stage===0 ? '중반에 브라움과 카이사에게 주세요.' : '같은 챔피언에게 재료 두 개를 주세요.'}</p>
      {gear.map(({champion:id,item,key})=>
        <button key={key} disabled={!study} aria-pressed={study?crafted.includes(key):undefined} onClick={()=>onUpdate({...match,crafted:toggle(crafted,key)})}>
          <Portrait entry={items.get(item)} eager/>
          <span><strong>{items.get(item)!.name}</strong> → {name(id)}
            <span className="first-parts">{recipes.get(item)!.map((part,i)=>
              <span key={i}>{i===1 && '+ '}<Portrait entry={items.get(part)} eager/>{items.get(part)!.name}</span>)}</span>
          </span>
          {study && <i>{crafted.includes(key) && <Icon name="check" size={15}/>}</i>}
        </button>)}
    </Modal>}
    {panel==='tools' && <Modal title={title} className="match-tools" onClose={close}>
      <p>{guide?'최종 명단을 나눈 연습 예시예요. ':''}비용은 1성 한 명씩 기준이에요.</p>
      <button className="button primary" onClick={()=>setPanel('levels')}><Icon name="board" size={16}/>레벨별 빌드업</button>
      {onPracticeLevel && <>
        <button className="button" onClick={()=>setPanel('budget')}>골드 계산기</button>
        <button className="button" onClick={()=>setPanel('notes')}>최근 복기</button>
      </>}
      {onPopout && <button className="button" onClick={()=>{close();onPopout(study?undefined:stage);}}><Icon name="external" size={16}/>작은 창으로 보기</button>}
      <TeamCode deck={{unitIds:units.map(u=>u.characterId)}} onCopied={onCodeCopied}/>
      {study && <button className="button" onClick={()=>setPanel('end')}>한 판 종료</button>}
    </Modal>}
    {panel==='notes' && <MatchNotes access={access} onClose={close}/>}
    {panel==='end' && <MatchEnd access={access} match={match} onClose={close} onEnd={()=>{close();select('');onEnd();}}/>}
  </main>;
}
