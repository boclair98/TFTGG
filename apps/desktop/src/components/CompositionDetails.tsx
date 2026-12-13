import { useEffect, useMemo, useState } from 'react';
import { api, errorMessage } from '../api';
import type { Catalog, Composition, CompositionInsights } from '../types';
import { Modal } from './Modal';
import { Portrait } from './Portrait';
import { Icon } from './Icon';
import { displayDate } from '../model';

const percentage = (rate: number | null) => rate === null ? '비율 미제공' : `${(rate * 100).toFixed(1)}%`;

export function CompositionDetails({ composition, catalog, onClose, onUse }: { composition: Composition; catalog: Catalog | null; onClose: () => void; onUse: (value: Composition) => void }) {
  const [data, setData] = useState<CompositionInsights | null>(null);
  const [error, setError] = useState(''); const [loading, setLoading] = useState(true); const [retry, setRetry] = useState(0);
  const champions = useMemo(() => new Map(catalog?.champions.map(value => [value.id, value]) || []), [catalog]);
  const items = useMemo(() => new Map(catalog?.items.map(value => [value.id, value]) || []), [catalog]);
  useEffect(() => {
    let active = true; setLoading(true); setError(''); setData(null);
    api<CompositionInsights>('GET', `/api/v1/compositions/${encodeURIComponent(composition.id)}/insights`)
      .then(value => { if (active) setData(value); }).catch(error => { if (active) setError(errorMessage(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [composition.id, retry]);
  return <Modal title="관측 조합 상세" wide className="insights-modal" onClose={onClose} footer={<div className="modal-actions"><button className="button ghost" onClick={onClose}>닫기</button><button className="button primary" disabled={!catalog} onClick={() => { onUse(composition); onClose(); }}>기물 구성 가져오기<Icon name="arrow" size={16} /></button></div>}>
    <div className="insight-scope"><span>세트 {composition.setNumber}</span><span>{composition.sampleBoards}보드 표본</span></div>
    <div className="insight-roster">{composition.unitIds.map((id, index) => <span key={`${id}-${index}`}><Portrait entry={champions.get(id)} eager={index < 12} /><span>{champions.get(id)?.name || '이름 미확인'}</span></span>)}</div>
    {loading && <p className="loading-line" role="status">상세 기록을 불러오는 중…</p>}
    {error && <div className="error-box" role="alert"><p>{error}</p><button className="button" onClick={() => setRetry(value => value + 1)}>상세 다시 불러오기</button></div>}
    {data && <div className="insight-content">
      <div className="insight-coverage">
        <span>세부 기록 {data.observedBoards}보드 · 누락 {data.detailCoverage.missingBoards}보드</span>
        {data.sampleAssessment === 'single_board' && <span className="status-pill caution">1보드 표본</span>}
      </div>
      <section className="insight-section"><h3>최종 순위 분포</h3>
        {data.placements.length ? <figure className="placement-chart"><div className="placement-columns">{data.placements.map(value => <div key={value.placement} aria-label={`${value.placement}위 ${value.boards}보드, ${percentage(value.rate)}`}><b>{value.boards}</b><div className="placement-bar-track"><span style={{ height: `${value.boards / Math.max(1, ...data.placements.map(item => item.boards)) * 100}%` }} /></div><span>{value.placement}위</span><small aria-label={percentage(value.rate)}>{value.rate === null ? '—' : percentage(value.rate)}</small></div>)}</div><figcaption>세부 기록 {data.observedBoards}보드 기준</figcaption></figure> : <p className="muted">순위 분포를 볼 수 있는 기록이 없어요.</p>}
      </section>
      <section className="insight-section"><h3>기물별 별·장비</h3><p className="hint">별은 관측 기물 전체, 장비는 장비 기록이 있는 기물 기준입니다.</p>
        {!data.units.length && <p className="muted">기물별 세부 기록이 없어요.</p>}
        {data.units.map(unit => <article className="observed-unit" key={unit.characterId}><header><Portrait entry={champions.get(unit.characterId)} /><div><h4>{champions.get(unit.characterId)?.name || '이름 미확인'}</h4><span>관측 기물 {unit.sampleInstances}개</span></div></header>
          <div className="observed-stars">{unit.starLevels.map(star => <span key={star.starLevel}><b>{star.starLevel}성</b> {star.instances}개 · {percentage(star.rate)}</span>)}</div>
          <p className="hint">장비 기록 {unit.equipment.knownInstances}개 · 누락 {unit.equipment.missingInstances}개 · 장비 없음 {unit.equipment.emptyInstances}개</p>
          {unit.equipment.items.length ? <ul className="observed-equipment">{unit.equipment.items.map((item, index) => {
            const known = item.idType === 'name' ? items.get(String(item.itemId)) : undefined;
            return <li key={`${item.idType}-${item.itemId}-${index}`}>{known && <Portrait entry={known} />}<span title={known ? undefined : String(item.itemId)}>{known?.name || '이름 미확인 장비'}</span><span>기물 {item.instances}개 · 장착 {item.occurrences}회 · {percentage(item.rate)}</span></li>;
          })}</ul> : <p className="hint">장착된 장비 기록이 없어요.</p>}
        </article>)}
      </section>
      <details className="insight-source">
        <summary>출처와 표본 범위</summary>
        <p>Riot 경기 기록 · {composition.platform.toUpperCase()} · 큐 {composition.queueId}</p>
        <p>관측 기간 {displayDate(data.observationPeriod?.firstPlayedAt)} ~ {displayDate(data.observationPeriod?.lastPlayedAt)}</p>
        <p className="version-text">{composition.gameVersion}</p>
        <p>수집한 최종 보드에서 집계했어요. 중복 기물도 각각 집계합니다.</p>
      </details>
    </div>}
  </Modal>;
}
