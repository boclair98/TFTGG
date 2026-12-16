import { useState } from 'react';
import { name } from '../guide-index';
import { price } from '../level-path';
import { roundBudget, type RoundActions } from '../round-plan';
import { xpToNext } from '../shop-model';

export function RoundBudget({turn,level}:{turn:RoundActions;level:number}) {
  const target=turn.rollTarget!;
  const [gold,setGold]=useState('');
  const [remaining,setRemaining]=useState(turn.canLevel?'':'0');
  const [buy,setBuy]=useState(String(turn.purchaseBudget));
  const ready=[gold,remaining,buy].every(text=>/^\d{1,3}$/.test(text));
  const result=ready && roundBudget(level,Number(gold),Number(remaining),Number(buy),turn.reserve!);
  return <details className="round-budget">
    <summary>레벨업 후 몇 번 돌릴까?</summary>
    <div>
      <label>보유 골드<input type="number" min={0} max={999} value={gold} onChange={e=>setGold(e.target.value)}/></label>
      {turn.canLevel && <label>{level}레벨까지 XP<input type="number" min={0} max={xpToNext[level-1]} value={remaining}
        onChange={e=>setRemaining(e.target.value)}/></label>}
      <label>구매비<input type="number" min={0} max={999} value={buy} onChange={e=>setBuy(e.target.value)}/></label>
    </div>
    <p aria-live="polite">{result ? result.short ? `${result.short}골드 부족 · 리롤 보류` :
      `XP ${result.xp}골드 → 리롤 최대 ${result.rolls}회` : '골드와 남은 XP를 범위 안의 정수로 입력하세요.'}</p>
    <small>구매비와 {turn.reserve}골드를 남겨요. {name(target)} 한 장은 {price(target)}골드예요.
      {turn.canLevel && ' 이미 올렸다면 XP는 0, 구매비는 남은 기물만 입력하세요.'} 판매금·무료 리롤 제외.</small>
  </details>;
}
