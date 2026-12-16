import { useState } from 'react';
import { champions, items, name, recipes, type GuideInfo } from '../guide-index';
import { changeLayout, starterRoles, type Match } from '../match-plan';
import type { DeckUnit } from '../types';
import { Board } from './Board';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { ShopPlan } from './ShopPlan';

type Props = {
  match:Match;
  title:string;
  units:DeckUnit[];
  board:DeckUnit[];
  guide?:GuideInfo;
  focus:string;
  readOnly:boolean;
  onUpdate:(match:Match)=>void;
  onClose:()=>void;
};

export function MatchBoard({match,title,units,board,guide,focus,onUpdate,onClose,readOnly}:Props) {
  const [selectedId,select]=useState(focus);
  const [moving,pick]=useState('');
  const custom=!readOnly && !!match.layouts?.[match.stage]?.active;
  const selected=board.find(u=>u.instanceId===selectedId) ?? board[0];
  const champion=selected.characterId;
  const equipment=selected.itemIds[0];
  const recipe=equipment && `${items.get(equipment)!.name} = ${recipes.get(equipment)!.map(id=>items.get(id)!.name).join(' + ')}`;
  const row=['앞줄','앞에서 두 번째 줄','뒤에서 두 번째 줄','뒷줄'][Math.floor(selected.cell!/7)];
  function change(action:Parameters<typeof changeLayout>[3]) {
    pick('');
    onUpdate(changeLayout(match,units,board.length,action));
  }
  function drop(id:string,cell:number) {
    select(id);
    change({id,cell});
  }
  function clickCell(cell:number) {
    if (custom && moving) return drop(moving,cell);
    const unit=board.find(u=>u.cell===cell);
    if (!unit) return;
    select(unit.instanceId);
    if (custom) pick(unit.instanceId);
  }
  return <Modal title={`${title} · ${board.length}명`} className="match-board" wide onClose={onClose}>
    {!readOnly && <div className="formation-tools">
      <div role="group" className="library-tabs" aria-label="배치 비교">
        <button aria-pressed={!custom} onClick={()=>change('basic')}>A 기본</button>
        <button aria-pressed={custom} onClick={()=>change('custom')}>B 직접 배치</button>
      </div>
      <button className="flip-field" aria-pressed={!!match.flipped}
        onClick={()=>{pick('');onUpdate({...match,flipped:!match.flipped});}}>
        <Icon name="mirror" size={16}/>좌우 반전
      </button>
    </div>}
    <Board units={board} champions={champions} items={items} beginner readonly={!custom}
      selectedId={custom ? moving : selected.instanceId} onCell={clickCell} onMove={custom ? drop : undefined}
      onEquipment={u=>{pick('');select(u.instanceId);}}/>
    {custom ? <div className="formation-help">
      <span role="status">{moving ? `${name(champion)} · 옮길 칸이나 교환할 챔피언을 누르세요.` :
        recipe ? `${name(champion)} · ${recipe}` :
        '챔피언을 끌거나, 챔피언과 옮길 칸을 차례로 누르세요.'}</span>
      <button className="button compact" onClick={()=>change('reset')}>B 초기화</button>
    </div> :
      <div className="match-position" aria-live="polite">
        <strong>{name(champion)}</strong> · {row} 왼쪽 {selected.cell!%7+1}번째
        <p>{recipe || (!guide ? starterRoles[champion] : '잠긴 자리는 같은 줄의 저렴한 챔피언으로 채워 두세요.')}</p>
      </div>}
    {guide && <ShopPlan guide={guide} selected={champion} opening={false}/>}
  </Modal>;
}
