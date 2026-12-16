import { useState } from 'react';
import { matchKey, matchPlan, starterStages, type Match } from '../match-plan';
import { name } from '../guide-index';
import { Modal } from './Modal';
import { StudyContent } from './StudyBoundary';
import type { Access } from '../practice-access';

const notesKey=matchKey+'.notes';
type Note = {at:number; deck:string; rank:number; memo:string; recap:string};

function readNotes():Note[] {
  const stored:unknown=JSON.parse(localStorage.getItem(notesKey) ?? '[]');
  if (!Array.isArray(stored)) throw new Error('Invalid notes');
  return stored.filter(n=>n && Number.isSafeInteger(n.at) && typeof n.deck==='string' &&
    Number.isInteger(n.rank) && n.rank>=1 && n.rank<=8 && typeof n.memo==='string' &&
    typeof n.recap==='string').slice(0,10);
}

export function MatchEnd({match,onClose,onEnd,access}:{match:Match;onClose:()=>void;onEnd:()=>void;access:Access}) {
  const [rank,setRank]=useState('');
  const [memo,setMemo]=useState('');
  const [failed,setFailed]=useState(false);
  const {units,title}=matchPlan(match.id)!;
  const count=`${match.bought.length}/${units.length}명 구매 · 장비 ${match.crafted.length}개`;
  function finish() {
    if (rank) {
      const pending=units.filter(u=>!match.bought.includes(u.instanceId)).map(u=>name(u.characterId));
      const recap=`${starterStages[match.stage].label} · ${count}`+(pending.length ? ` · 못 모은 챔피언: ${pending.join(', ')}` : '');
      const note:Note={at:Date.now(),deck:title,rank:Number(rank),memo:memo.trim(),recap};
      try { localStorage.setItem(notesKey,JSON.stringify([note,...readNotes()].slice(0,10))); }
      catch { setFailed(true); return; }
    }
    onEnd();
  }
  return <Modal title="이번 판을 마칠까요?" onClose={onClose}>
    <StudyContent access={access}>
    <h3>{title} · {count}</h3>
    <p className="muted">구매·장비 체크와 직접 배치를 지우고 나르와 올라프부터 다시 시작해요.</p>
    <details className="match-note">
      <summary>이번 판 복기 남기기 (선택)</summary>
      <label>최종 순위
        <select value={rank} onChange={e=>{setRank(e.target.value);setFailed(false);}}>
          <option value="">기록 안 함</option>
          {Array.from({length:8},(_,i)=><option key={i} value={i+1}>{i+1}위</option>)}
        </select>
      </label>
      {rank && <label>다음 판에 기억할 점
        <textarea value={memo} rows={2} maxLength={120} onChange={e=>setMemo(e.target.value)} placeholder="예: 카이사를 반대편으로 옮기기"/>
      </label>}
      <p className="muted">순위를 고르면 이 기기에 최근 10판까지 보관해요.</p>
    </details>
    {failed && <p role="alert">복기를 저장하지 못했어요. 다시 시도하거나 ‘기록 안 함’을 선택하세요.</p>}
    <div className="button-row"><button className="button" onClick={onClose}>계속하기</button>
      <button className="button primary" onClick={finish}>{rank?'복기 저장하고 종료':'기록 지우고 종료'}</button></div>
    </StudyContent>
  </Modal>;
}

export function MatchNotes({onClose,access}:{onClose:()=>void;access:Access}) {
  return <Modal title="최근 복기" className="match-notes" onClose={onClose}>
    <StudyContent access={access}><RecentNotes/></StudyContent>
  </Modal>;
}

function RecentNotes() {
  const [notes,setNotes]=useState(()=>{
    try { return readNotes(); } catch { return null; }
  });
  const [failed,setFailed]=useState(false);
  function remove(at:number) {
    try {
      const next=readNotes().filter(n=>n.at!==at);
      localStorage.setItem(notesKey,JSON.stringify(next));
      setNotes(next);
      setFailed(false);
    } catch { setFailed(true); }
  }
  return <>
    {!notes && <p role="alert">이 기기의 복기를 읽을 수 없어요.</p>}
    {notes?.length===0 && <p>한 판 종료 시 ‘이번 판 복기 남기기’에서 순위를 선택하세요.</p>}
    {failed && <p role="alert">복기를 삭제하지 못했어요.</p>}
    {notes?.map(n=><article key={n.at}>
      <strong>{n.rank}위 · {n.deck}</strong>
      <small>{new Date(n.at).toLocaleDateString('ko-KR')}</small>
      <p className="muted">{n.recap}</p>
      {n.memo && <p>{n.memo}</p>}
      <button className="button compact" onClick={()=>remove(n.at)}>복기 삭제</button>
    </article>)}
  </>;
}
