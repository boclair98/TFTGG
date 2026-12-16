import { useState } from 'react';
import { champions, items, name, partIds, recipes } from '../guide-index';
import { examplePlacement } from '../example-placement';
import library from '../guide-library.json';
import { craftPracticeItem, practiceRecipes } from '../practice-recipes';
import { fieldSlots, teamSlots } from '../set19-guide';
import { canTrade, equipPiece, mergeCopies, saleValue, sellPiece, type PracticeUnit } from '../practice-market';
import { newUnit } from '../model';
import type { Situation } from '../coach';
import { Portrait } from './Portrait';
import { Board } from './Board';
import { PracticeMarket } from './PracticeMarket';

const equipment=[...partIds,...recipes.keys()];
const replace=(units:PracticeUnit[],unit:PracticeUnit)=>units.map(u=>unit.instanceId===u.instanceId?unit:u);

type Inventory=Pick<Situation,'units'|'loose'>;
type BoardProps = {recording:true;state:Inventory & Pick<Situation,'level'>;update:(patch:Partial<Inventory>)=>void}
  | {recording?:false;state:Situation;target:string;update:(patch:Partial<Situation>)=>void};
export function PracticeBoard(props:BoardProps) {
  const {state,update,recording}=props;
  const {units,loose}=state;
  const [selected,select]=useState('');
  const [champion,setChampion]=useState('DA_Gnar19');
  const [item,setItem]=useState(equipment[0]);
  const unit=units.find(u=>u.instanceId===selected);
  const bench=units.filter(u=>u.cell===null);
  const field=fieldSlots(units);
  const available=field+teamSlots(champion)<=state.level;
  const trading=!props.recording && canTrade(props.state);
  const refund=unit && !props.recording && trading ? saleValue(unit,props.state.assumeDisputed) : undefined;
  const combined=unit && !recording && mergeCopies(units,loose,unit.characterId,unit.starLevel);
  const crafts=recording?[]:practiceRecipes(library.catalog,loose).filter(r=>!r.missing.length);
  function add(onBench:boolean) {
    const next=newUnit(champion,null);
    const placed=onBench ? next : examplePlacement([...units.filter(u=>u.cell!==null),next]).at(-1)!;
    update({units:[...units,recording?placed:{...placed,edited:true}]});
    select(placed.instanceId);
  }
  function place(id:string,cell:number|null) {
    const source=units.find(u=>u.instanceId===id);
    if (!source) return;
    const dest=cell===null ? undefined : units.find(u=>u.cell===cell);
    if (cell===null && source.cell!==null && bench.length>=9) return;
    const moved=units.map(u=>u===source?{...u,cell}:u===dest?{...u,cell:source.cell}:u);
    if (fieldSlots(moved)>state.level && fieldSlots(moved)>=field) return;
    update({units:moved});
    select('');
  }
  function click(cell:number) {
    const occupant=units.find(u=>u.cell===cell);
    if (unit && unit!==occupant) place(unit.instanceId,cell);
    else select(unit?'':occupant?.instanceId ?? '');
  }
  return <section className="lab-card lab-board" aria-label={recording?'당시 전장':'연습 전장'}>
    <header><h2>전장 {field} / {state.level}</h2>
      {!recording && <button type="button" className="button compact" onClick={()=>{update({units:[],loose:[]});select('');}}>비우기</button>}</header>
    {recording && <p>대기석에 기물을 추가하고 확인한 칸을 눌러 배치하세요. 위치를 모르면 아래 기물 메모에만 적어 주세요.</p>}
    <Board units={units} champions={champions} items={items} selectedId={selected} onMove={place} onCell={click}/>
    {!!field && <div className="lab-lineup">{[true,false].map(front=>{
      const row=units.filter(u=>u.cell!==null && (u.cell<14)===front).sort((a,b)=>a.cell!-b.cell!);
      return !!row.length && <p key={String(front)}><b>{front?'앞줄':'뒷줄'}</b> {row.map(u=>name(u.characterId)).join(' · ')}</p>;
    })}</div>}
    <div className="lab-bench"><span>대기석 {bench.length} / 9</span>
      {bench.map(u=><button type="button" key={u.instanceId} aria-pressed={unit===u} onClick={()=>select(unit===u?'':u.instanceId)}>
        <Portrait entry={champions.get(u.characterId)}/>{name(u.characterId)} {u.starLevel}성
      </button>)}
    </div>
    {!props.recording && trading && <PracticeMarket state={props.state} target={props.target} update={props.update} select={select}/>}
    {unit ? <div className="lab-picked">
      <div className="lab-row">
        <strong>{name(unit.characterId)}</strong>
        <select aria-label="기물 성급" value={unit.starLevel} onChange={e=>update({units:replace(units,{
          ...unit,starLevel:Number(e.target.value),...(!recording && {edited:true}),
        })})}>
          {[1,2,3].map(n=><option key={n} value={n}>{n}성</option>)}
        </select>
        {unit.cell!==null && <button type="button" className="button compact" disabled={bench.length>=9} onClick={()=>place(unit.instanceId,null)}>대기석으로</button>}
        {!props.recording && refund!==undefined && <button type="button" className="button compact"
          disabled={props.state.gold+refund>999} onClick={()=>{
            if (props.recording) return;
            const result=sellPiece(props.state,unit.instanceId);
            if ('patch' in result) {props.update(result.patch);select('');}
          }}>{name(unit.characterId)} 판매 +{refund}골드</button>}
        {combined && combined.kept && <button type="button" className="button compact" onClick={()=>{
          update({units:combined.units,loose:combined.loose});
          select(combined.kept!.instanceId);
        }}>{combined.kept.starLevel}성 합성</button>}
        <button type="button" className="button compact" onClick={()=>{update({units:units.filter(u=>u!==unit),loose:[...loose,...unit.itemIds]});select('');}}>기물 빼기</button>
        <button type="button" className="button compact" onClick={()=>select('')}>선택 해제</button>
      </div>
      {!recording && unit.edited && <small>무료로 추가하거나 성급을 바꾼 기물은 판매할 수 없어요.</small>}
      {!recording && !unit.edited && trading && refund===undefined && <small>{champions.get(unit.characterId)!.cost>5
        ? '7골드 기물은 직접 추가·배치만 가능해요.' : '조건 편집에서 자료 불일치 기물의 해금 가정을 확인하세요.'}</small>}
      <p>다른 칸을 누르면 이동·교환해요. 장비를 누르면 보관함으로 옮겨요.</p>
      <div className="lab-bench">{unit.itemIds.map((id,i)=><button type="button" key={i} onClick={()=>update({
        loose:[...loose,id],units:replace(units,{...unit,itemIds:unit.itemIds.filter((_,j)=>i!==j)}),
      })}><Portrait entry={items.get(id)}/>{items.get(id)!.name}</button>)}</div>
    </div> : <p>기물을 누르면 성급·장비·배치를 편집해요.</p>}
    <div className="lab-row">
      <select aria-label="추가할 기물" value={champion} onChange={e=>setChampion(e.target.value)}>
        {[...champions.keys()].map(id=><option key={id} value={id}>{name(id)} · {champions.get(id)!.cost}골드{teamSlots(id)>1?' · 2칸':''}</option>)}
      </select>
      {!recording && <button type="button" className="button compact" disabled={!available} onClick={()=>add(false)}>전장 추가</button>}
      <button type="button" className="button compact" disabled={bench.length>=9} onClick={()=>add(true)}>대기석 추가</button>
    </div>
    <div className="lab-row">
      <select aria-label="추가할 장비" value={item} onChange={e=>setItem(e.target.value)}>
        {equipment.map(id=><option key={id} value={id}>{items.get(id)!.name}</option>)}
      </select>
      <button type="button" className="button compact" disabled={loose.length>=20} onClick={()=>update({loose:[...loose,item]})}>보관함 추가</button>
    </div>
    {!!loose.length && <div className="lab-bench"><span>보관함</span>{loose.map((id,i)=>{
      const rest=loose.filter((_,j)=>i!==j);
      const worn=unit && equipPiece(unit,id,!!recording);
      const result=worn?.itemIds.find((item,j)=>item!==unit?.itemIds[j]);
      return <span key={i} className="lab-bag">
        <button type="button" disabled={!worn} onClick={()=>worn && update({loose:rest,units:replace(units,worn)})}>
          <Portrait entry={items.get(id)}/>{items.get(id)!.name}{result && result!==id && ` → ${items.get(result)!.name}`} 장착</button>
        <button type="button" aria-label={`${items.get(id)!.name} 보관함에서 빼기`} onClick={()=>update({loose:rest})}>×</button>
      </span>;
    })}</div>}
    {!!crafts.length && <div className="lab-bench">{crafts.map(({itemId})=>
      <button type="button" key={itemId} onClick={()=>{
        const next=craftPracticeItem(library.catalog,loose,itemId);
        if (next) update({loose:next});
      }}><Portrait entry={items.get(itemId)}/>{items.get(itemId)!.name} 조합</button>)}</div>}
    {loose.length>20 && <small>보관함 한도 초과 · {loose.length-20}개를 임시 보관 중이에요.</small>}
    <small>{recording?'직접 본 배치와 장비만 기록하세요.':'직접 추가·성급 변경은 무료 편집이에요. 판매할 기물은 연습 상점에서 사세요.'}</small>
  </section>;
}
