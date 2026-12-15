import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { copyText } from './api';
import { Brand } from './components/Brand';
import { GuideLibrary } from './components/GuideLibrary';
import type { PivotDraft } from './components/GuidePivot';
import { Icon } from './components/Icon';
import { Modal } from './components/Modal';
import { starterSet } from './components/BeginnerGuide';
import { pivotOptions } from './pivot';
import './styles.css';
import './starlight.css';
import './components/opening.css';
import './trial.css';

const build = document.documentElement.dataset.build ?? 'dev';

// A page reload is not a return visit. Only remember the first day a result was opened.
function returningReader() {
  try {
    const key = `tftgg.trial.firstGuide.${build}`;
    const today = new Date().toDateString();
    const first = localStorage.getItem(key);
    if (!first) localStorage.setItem(key, today);
    return first && first !== today ? '다른 날 재사용' : '첫 사용일';
  } catch {
    return '재사용 확인 불가';
  }
}

function unopenedSummary(conditions?:PivotDraft) {
  if (!conditions || !(conditions.keep.length || conditions.owned.length || conditions.part)) return '조건 미선택';
  const { keep, owned, part, result } = conditions;
  return pivotOptions('',keep,part,result,owned).length ? '추천 결과에서 공략 미열람' : '일치하는 덱 없음';
}

function Feedback({summary, onClose}: {summary:string; onClose:()=>void}) {
  const [answer, setAnswer] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<'idle'|'copied'|'manual'>('idle');
  const text = [`TFTGG ${build} · 다음 판 덱: ${answer || '미응답'}`, summary, note.trim()].filter(Boolean).join('\n');
  return <Modal title="다음 판에 쓸 덱을 골랐나요?" onClose={onClose} className="trial-feedback">
    <div className="button-row">
      {['골랐어요','못 골랐어요'].map(choice=>
        <button key={choice} className="button" aria-pressed={answer===choice} onClick={()=>{
          setAnswer(choice); setStatus('idle');
        }}>{choice}</button>)}
    </div>
    <label htmlFor="trial-note">도움이 됐거나 막힌 부분이 있다면?</label>
    <textarea id="trial-note" rows={3} maxLength={300} value={note} placeholder="한 줄 의견 (선택)"
      onChange={event=>{ setNote(event.target.value); setStatus('idle'); }}/>
    <p className="muted small">후기에 포함되는 사용 기록</p>
    <p className="trial-summary">{summary}</p>
    <button className="button primary" onClick={()=>void copyText(text).then(()=>setStatus('copied'),()=>setStatus('manual'))}>
      <Icon name="copy"/>후기 복사
    </button>
    <p role="status">{status==='manual' ? '아래 내용을 직접 복사해 주세요.' :
      status==='copied' ? '복사했어요. 체험판을 준 사람에게 붙여넣어 보내 주세요.' : '복사한 후기를 직접 보내 주세요. 자동 전송되지 않아요.'}</p>
    {status==='manual' && <textarea aria-label="후기 내용" readOnly rows={4} value={text} onFocus={e=>e.currentTarget.select()}/>}
  </Modal>;
}

function Trial() {
  const [started] = useState(()=>performance.now());
  const [conditions, setConditions] = useState<PivotDraft>();
  const [firstOpen, setFirstOpen] = useState<string>();
  const [visit, setVisit] = useState('');
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState(false);
  function openResult(source:'추천'|'즐겨찾기'|'한 판') {
    if (firstOpen===undefined) setFirstOpen(`첫 공략까지 ${Math.ceil((performance.now()-started)/1000)}초 (${source})`);
    setVisit(returningReader());
  }
  return <div className="app-shell">
    <header className="app-header trial-header">
      <Brand/><span className="set-pill">세트 {starterSet}</span>
      <span className="trial-label">한 판 가이드</span>
    </header>
    <GuideLibrary startFocused recommend conditions={conditions} onConditions={setConditions}
      onRecommendationOpen={openResult} onCodeCopied={()=>setCopied(true)}/>
    <footer className="trial-footer">
      <span>TFTGG는 Riot Games가 보증하는 제품이 아닙니다.</span>
      <button className="button" onClick={()=>setFeedback(true)}><Icon name="note" size={16}/>사용 후기</button>
    </footer>
    {feedback && <Feedback onClose={()=>setFeedback(false)} summary={firstOpen===undefined ? unopenedSummary(conditions) :
      `${firstOpen} · 팀 코드 복사 ${copied?'성공':'기록 없음'} · ${visit}`}/>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<Trial/>);
