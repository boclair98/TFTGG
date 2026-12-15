import { useId, useState } from 'react';
import './gold-budget.css';

const reserveOptions = [0, 10, 20, 30, 40, 50];
const rerollCost = 2;

function formatGold(value: number | bigint) {
  return `${value.toLocaleString('ko-KR')}골드`;
}

export function GoldBudget({ cost }: { cost: number }) {
  const [goldInput, setGoldInput] = useState('50');
  const [reserve, setReserve] = useState(30);
  const inputErrorId = useId();
  const gold = Number(goldInput);
  const validGold = goldInput !== '' && !/\D/.test(goldInput) && Number.isSafeInteger(gold);
  const validCost = Number.isSafeInteger(cost) && cost >= 0;
  const afterPurchase = validGold && validCost ? gold - cost : null;
  const rerolls = afterPurchase === null ? 0 : Math.floor(Math.max(0, afterPurchase - reserve) / rerollCost);
  const balance = afterPurchase !== null && afterPurchase >= 0 ? afterPurchase - rerolls * rerollCost : null;
  const interest = balance === null ? null : Math.min(5, Math.floor(balance / 10));
  const shortfall = afterPurchase !== null && afterPurchase < reserve ? BigInt(reserve) - BigInt(afterPurchase) : 0n;

  return (
    <section className="gold-budget" aria-label="골드 예산 계산기">
      <p className="gold-budget-note">현재 단계의 미구매 챔피언을 1성 한 장씩 구매하는 기준입니다.</p>
      <div className="gold-budget-fields">
        <label>
          현재 골드
          <input
            type="text"
            inputMode="numeric"
            value={goldInput}
            onChange={event => setGoldInput(event.currentTarget.value)}
            aria-invalid={!validGold}
            aria-describedby={validGold ? undefined : inputErrorId}
          />
        </label>
        <label>
          남기고 싶은 골드
          <select value={reserve} onChange={event => setReserve(Number(event.currentTarget.value))}>
            {reserveOptions.map(option => <option key={option} value={option}>{formatGold(option)}</option>)}
          </select>
        </label>
      </div>
      <div role="status" aria-atomic="true">
        {!validGold && <p id={inputErrorId} className="gold-budget-error">현재 골드는 0 이상의 정수를 숫자로 입력해 주세요.</p>}
        {!validCost && <p className="gold-budget-error">챔피언 구매비를 확인할 수 없습니다.</p>}
        {afterPurchase !== null && (
          <dl className="gold-budget-results">
            <div><dt>챔피언 구매비</dt><dd>{formatGold(cost)}</dd></div>
            <div><dt>가능한 리롤 (2골드/회)</dt><dd>{rerolls.toLocaleString('ko-KR')}회</dd></div>
            <div><dt>예상 잔액</dt><dd>{balance === null ? '구매 불가' : formatGold(balance)}</dd></div>
            <div><dt>예상 이자</dt><dd>{interest === null ? '계산 불가' : formatGold(interest)}</dd></div>
            <div><dt>부족액 (구매비 + 목표 잔액 기준)</dt><dd>{formatGold(shortfall)}</dd></div>
          </dl>
        )}
      </div>
      <p className="gold-budget-note">이자는 잔액 10골드당 1골드, 최대 5골드입니다.</p>
    </section>
  );
}
