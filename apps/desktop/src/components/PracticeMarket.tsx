import { useState } from 'react';
import { champions, name } from '../guide-index';
import { price } from '../level-path';
import { budget, type Situation } from '../coach';
import { availableShop, buyOffer, offerAllowed, previewPurchase } from '../practice-market';
import { gateFor } from '../set19-guide';
import { shopUnits } from '../shop-model';
import { Portrait } from './Portrait';

const ids=[...shopUnits.keys()].sort((a,b)=>name(a).localeCompare(name(b),'ko'));

export function PracticeMarket({state,target,update,select}:{
  state:Situation;target:string;update:(patch:Partial<Situation>)=>void;select:(id:string)=>void;
}) {
  const [notice,report]=useState<{text:string;shop:Situation['shop'];gold:number}>();
  const tell=(text:string,patch:Partial<Situation>={})=>report({text,shop:patch.shop ?? state.shop,gold:patch.gold ?? state.gold});
  const shop=availableShop(state);
  function fill() {
    const examples=[target,...state.units.map(u=>u.characterId),...ids]
      .filter(id=>!gateFor(id) && offerAllowed(state,id,[]));
    const unique=[...new Set(examples)];
    const patch={shop:availableShop({...state,shop:[unique[0],unique[0],unique[0],unique[1],unique[2]]})};
    update(patch);
    tell('합성 연습용 예시 · 실제 추첨이 아니에요.',patch);
  }
  function buy(i:number) {
    const result=buyOffer(state,i);
    if ('error' in result) return tell(result.error);
    update(result.patch);
    select(result.selected!);
    tell(result.message,result.patch);
  }
  return <details className="lab-market">
    <summary>연습 상점 · {state.gold}골드 · 이자 {budget(state,0,0,0)!.interest}</summary>
    <div className="lab-fields">
      <div className="lab-row">
        <button type="button" className="button compact" onClick={fill}>합성 예시 채우기</button>
        <button type="button" className="button compact" onClick={()=>{update({shop:[]});tell('');}}>상점 비우기</button>
      </div>
      {shop.map((id,i)=>{
        const others=shop.filter((_,j)=>i!==j);
        const after=id && budget(state,price(id),0,0);
        const preview=id && previewPurchase(state,id);
        return <div className="lab-row" key={i}>
          {id ? <Portrait entry={champions.get(id)} eager/> : <span className="lab-empty">{i+1}</span>}
          <select aria-label={`연습 상점 ${i+1}번 칸`} value={id} onChange={e=>{
            update({shop:shop.map((value,j)=>i===j?e.target.value:value)});
            tell('');
          }}>
            <option value="">기물 선택</option>
            {ids.filter(candidate=>offerAllowed(state,candidate,others)).map(candidate=>
              <option key={candidate} value={candidate}>{name(candidate)} · {price(candidate)}골드{gateFor(candidate)?' · 해금 가정':''}</option>)}
          </select>
          {after && preview && <button type="button" className="button compact" aria-label={`${i+1}번 ${name(id)} 구매`}
            disabled={!!preview.error} onClick={()=>buy(i)}>
            {preview.error || `${preview.star>1?`${preview.star}성 합성`:'구매'} → ${after.balance}골드 · 이자 ${after.interest}`}</button>}
        </div>;
      })}
      {notice && notice.gold===state.gold && notice.shop===state.shop && notice.text && <b role="status">{notice.text}</b>}
      <small>가상 5칸 · 같은 성급 3장 구매 시 자동 합성. 전장 우선으로 남기고 넘친 장비는 보관함에 돌려줘요. 조건부 기물은 해금 가정이에요.</small>
    </div>
  </details>;
}
