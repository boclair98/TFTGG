import { useId, useLayoutEffect, useState, type FormEvent } from 'react';
import {
  analyseObserved, blankEntry, blankRound, difference, eligibleVideo, loadJournal, localDate, matchesQuery,
  extraObservations, maxRounds, metrics, observations, observedThrough, parseEntry, performanceOf, practiceFocus,
  evidenceTypes, expertise, journalKey, readableBoard, rehearsal, saveJournal, similarCases, supportedPatch,
  type JournalEntry, type JournalRound, type Observation,
} from '../round-journal';
import { budget, type Situation } from '../coach';
import { champions, items, name } from '../guide-index';
import { guideRelease, rosterGroups } from '../set19-guide';
import { Board } from './Board';
import { PracticeBoard } from './PracticeBoard';
import { CoachingLab } from './CoachingLab';
import { Icon } from './Icon';
import { Modal } from './Modal';
import './replay-studio.css';

const tabs = { mine: '내 경기', growth: '성장 통계', videos: '운영자 영상' };
type Tab = keyof typeof tabs;
const errorText = (error: unknown) => error instanceof Error ? error.message : '기록을 확인해 주세요.';
const numeric = (value: string) => value === '' ? null : Number(value);
const signed = (value: number) => value > 0 ? `+${value}` : String(value);

function RoundFields({ row, index, video, patch, change, remove }: {
  row: JournalRound; index: number; video: boolean; patch:string;
  change: (patch: Partial<JournalRound>) => void; remove?: () => void;
}) {
  const [editingBoard, editBoard] = useState(false);
  const board = row.board ?? { releaseId:guideRelease, units:[], loose:[] };
  const field = ({key,label}: typeof observations[number]) => <label key={key}>{label}
    <textarea aria-label={label} rows={2} maxLength={500} required={video && key === 'action'} value={row[key]}
      onChange={event => change({ [key]: event.target.value })} />
  </label>;
  return <fieldset className="rj-round">
    <legend>{index + 1}번째 기록</legend>
    <div className="rj-line">
      <label>라운드<input name="round" required maxLength={3} placeholder="스테이지-라운드" value={row.round}
        onChange={event => change({ round: event.target.value })} /></label>
      {video && <label>타임스탬프<input required maxLength={8} placeholder="분:초 또는 시:분:초"
        value={row.timestamp} onChange={event => change({ timestamp: event.target.value })} /></label>}
      {remove && <button className="icon-button" type="button" aria-label={`${index + 1}번째 라운드 삭제`}
        onClick={remove}><Icon name="trash" /></button>}
    </div>
    <div className="rj-fields rj-four">
      {metrics.map(({ key, label, min, max }) => <label key={key}>{label}
        <input type="number" inputMode="numeric" min={min} max={max} placeholder="미기록" value={row[key] ?? ''}
          onChange={event => change({ [key]: numeric(event.target.value) })} />
      </label>)}
    </div>
    {(row.board || supportedPatch(patch)) && <details className="rj-board" onToggle={event=>editBoard(event.currentTarget.open)}>
      <summary>전장 직접 기록 (선택){row.board && ` · 기물 ${board.units.length}명`}</summary>
      {!readableBoard(board) ? <p>다른 자료 버전의 전장이에요. 원본을 보존해요.</p> :
        !row.level || row.level<1 || row.level>10 || !Number.isInteger(row.level) ? <p>레벨을 먼저 입력해 주세요.</p> :
        editingBoard && <div className="lab-page rj-board-editor">
          <PracticeBoard recording state={{...board,level:row.level}} update={delta=>{
            const next={...board,...delta};
            change({board:next.units.length || next.loose.length ? next : undefined});
          }}/>
        </div>}
      {row.board && <button className="button compact" type="button" onClick={()=>change({board:undefined})}>전장 기록 빼기</button>}
    </details>}
    <div className="rj-fields">{observations.slice(0,-extraObservations.length).map(field)}</div>
    {video && <>
      <label>화면에서 직접 확인한 행동
        <select aria-label="화면에서 직접 확인한 행동" value={row.evidence ?? ''} onChange={e=>change({evidence:evidenceTypes.find(type=>type===e.target.value)})}>
          <option value="">유형 미지정 · 선수 비교 제외</option>
          {evidenceTypes.map(type=><option key={type}>{type}</option>)}
        </select>
      </label>
      <label>발언·해설 (선택)
        <textarea rows={2} maxLength={500} placeholder="화자와 발언을 적으세요. 관측 행동과 분리해요."
          value={row.commentary ?? ''} onChange={e=>change({commentary:e.target.value})}/>
      </label>
    </>}
    <details className="rj-past">
      <summary>대기석 · 성급 · 시너지 · 증강 · 전투 결과</summary>
      <div className="rj-fields">{extraObservations.map(field)}</div>
      <label className="rj-review-label">전투 결과
        <textarea rows={2} maxLength={500} placeholder="이후 결과를 열 때만 표시해요." value={row.combat}
          onChange={event => change({combat:event.target.value})}/>
      </label>
    </details>
    <label className="rj-review-label">사후 해석
      <textarea rows={2} maxLength={1000} placeholder="판단의 이유나 추측은 여기에 따로 적어 주세요."
        value={row.interpretation} onChange={event => change({ interpretation: event.target.value })} />
    </label>
  </fieldset>;
}

function EntryEditor({ initial, editing, onSave, onClose }: {
  initial: JournalEntry; editing: boolean; onSave: (entry: JournalEntry) => Promise<void>; onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const formId = useId();
  const { video, rounds } = draft;
  const title = `${video ? '운영자 영상' : '종료 경기'} ${editing ? '수정' : '기록'}`;
  function change(patch: Partial<JournalEntry>) {
    setError('');
    setDraft({ ...draft, video: video && { ...video, reviewed: false }, ...patch });
  }
  function changeSource(patch: Partial<NonNullable<JournalEntry['video']>>) {
    if (video) change({ video: { ...video, ...patch, rightsConfirmed: false, reviewed: false } });
  }
  function addRound() {
    change({ rounds: [...rounds, blankRound()] });
    requestAnimationFrame(() => document.getElementById(formId)?.querySelectorAll<HTMLInputElement>('[name=round]')[rounds.length]?.focus());
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    try {
      if (Array.from(event.currentTarget.querySelectorAll('input')).some(field => field.validity.badInput)) {
        throw new Error('숫자와 날짜를 확인해 주세요.');
      }
      const recorded = video ? rounds : rounds.filter(row => Object.values(row).some(value => value != null && value !== ''));
      const parsed = parseEntry({ ...draft, rounds: recorded });
      setSaving(true);
      await onSave(parsed);
    } catch (reason) { setSaving(false); setError(errorText(reason)); }
  }
  return <Modal title={title} wide className="rj-editor" onClose={() => { if (!saving) onClose(); }} footer={<>
    {error && <p className="rj-error" role="alert">{error}</p>}
    <div className="modal-actions">
      <button className="button ghost" type="button" disabled={saving} onClick={onClose}>취소</button>
      <button className="button primary" type="submit" form={formId} disabled={saving}><Icon name="check" />{saving ? '저장 중…' : '기록 저장'}</button>
    </div>
  </>}>
    <form id={formId} className="rj-stack" noValidate inert={saving} onSubmit={submit}>
      <p className="rj-muted">{video
        ? '영상에서 확인한 사실만 기록하세요. 출처와 패치, 라운드별 시각과 행동은 필수예요. 최종 덱과 순위는 모르면 비워 두세요.'
        : '종료한 내 경기의 날짜, 패치, 최종 덱과 순위를 입력하세요. 라운드 없이도 저장할 수 있어요.'}</p>
      {video && <>
        <label>유튜브 URL<input type="url" required maxLength={2048} value={video.url}
          onChange={event => changeSource({ url: event.target.value })} /></label>
        <div className="rj-fields">
          <label>채널<input required maxLength={100} value={video.channel} onChange={event => changeSource({ channel: event.target.value })} /></label>
          <label>플레이어<input required maxLength={100} value={video.player} onChange={event => changeSource({ player: event.target.value })} /></label>
        </div>
        <label>경기 구분<input maxLength={120} placeholder="예: 대회명 · 결승 2경기" value={video.match ?? ''}
          onChange={e=>changeSource({match:e.target.value})}/></label>
        <details className="rj-past" open={!!initial.video?.qualification}>
          <summary>선수 비교 근거 (선택)</summary>
          <p className="rj-muted">경기 당시 출전·랭크를 확인한 공개 자료를 적으세요. 직접 확인한 행동만 선수 비교에 써요.</p>
          <label>근거 유형<select aria-label="근거 유형" value={video.qualification ?? ''} onChange={e=>changeSource({qualification:expertise.find(role=>role===e.target.value)})}>
            <option value="">일반 영상</option>
            {expertise.map(role=><option key={role}>{role}</option>)}
          </select></label>
          <label>출전·순위 근거 주소<input type="url" maxLength={1024} placeholder="https://…" value={video.proof ?? ''}
            onChange={e=>changeSource({proof:e.target.value})}/></label>
        </details>
      </>}
      <div className="rj-fields">
        <label>{video ? '영상 날짜' : '경기 날짜'}<input type="date" required max={localDate()} value={draft.date}
          onChange={event => change({ date: event.target.value })} /></label>
        <label>패치<input required maxLength={32} value={draft.patch} onChange={event => change({ patch: event.target.value })} /></label>
        <label>최종 덱<input required={!video} maxLength={100} value={draft.deck} onChange={event => change({ deck: event.target.value })} /></label>
        <label>최종 순위<input type="number" inputMode="numeric" required={!video} min={1} max={8}
          placeholder="1~8" value={draft.rank ?? ''} onChange={event => change({ rank: numeric(event.target.value) })} /></label>
      </div>
      {!video && <label>경기 시각 (선택)<input type="time" value={draft.time ?? ''} onChange={e=>change({time:e.target.value})}/></label>}
      <details className="rj-intro" open={!!video || editing}>
        <summary>라운드별 관측 {video?'':'(선택)'}</summary>
        <div className="rj-stack">
        <p className="rj-muted">라운드 순서로 정렬해요. 모르는 수치는 비워 두고 리롤은 해당 라운드 횟수만 적어 주세요.</p>
      {rounds.map((row, index) => <RoundFields key={index} row={row} index={index} video={!!video} patch={draft.patch}
        change={patch => change({ rounds: rounds.map((item, i) => index === i ? { ...item, ...patch } : item) })}
        remove={video && rounds.length === 1 ? undefined : () => change({ rounds: rounds.filter((_, i) => i !== index) })} />)}
      <button type="button" className="button" disabled={rounds.length >= maxRounds}
        onClick={addRound}><Icon name="plus" />라운드 추가</button>
        </div>
      </details>
      <label className="rj-review-label">경기 메모
        <textarea rows={3} maxLength={2000} placeholder="복기에서 이후 결과를 열면 보여요."
          value={draft.notes} onChange={event => change({ notes: event.target.value })} />
      </label>
      {video && <fieldset className="rj-round">
        <legend>권한 및 검수</legend>
        <p className="rj-muted">두 항목을 모두 확인한 영상만 이 기기의 유사 사례에 포함해요. 내용을 바꾸면 다시 검수해야 해요.</p>
        <label className="rj-check"><input type="checkbox" checked={video.rightsConfirmed}
          onChange={event => change({ video: { ...video, rightsConfirmed: event.target.checked, reviewed: false } })} />영상 사용 권한 확인</label>
        <label className="rj-check"><input type="checkbox" checked={video.reviewed} disabled={!video.rightsConfirmed}
          onChange={event => change({ video: { ...video, reviewed: event.target.checked } })} />출처와 관측 내용 검수 완료</label>
      </fieldset>}
    </form>
  </Modal>;
}

function RecordList({ entries, video, query, search, open }: {
  entries: JournalEntry[]; video: boolean; query: string; search: (text: string) => void; open: (entry: JournalEntry) => void;
}) {
  const filtered = query.trim() ? entries.filter(entry => matchesQuery(entry, query)) : entries;
  return <section className="rj-stack" aria-label={video ? '운영자 영상 목록' : '내 경기 목록'}>
    {video && <p className="rj-callout">운영자용 로컬 기록이에요. 미검수 영상은 비공개로 보관하며, 검수 후에도 외부에 게시되지 않아요.</p>}
    <div className="rj-line">
      <label className="search-input"><Icon name="search" size={17} />
        <input type="search" aria-label="기록 검색" maxLength={100} placeholder={video ? '채널, 플레이어, 패치, 행동 검색' : '덱, 날짜, 패치, 메모 검색'}
          value={query} onChange={event => search(event.target.value)} />
      </label>
      <span className="rj-muted">{filtered.length}건</span>
    </div>
    {!filtered.length && <div className="rj-empty">
      <Icon name={video ? 'book' : 'note'} size={30} />
      <h2>{query.trim() ? '검색 결과가 없어요' : video ? '저장한 영상이 없어요' : '아직 기록한 경기가 없어요'}</h2>
      <p>{query.trim() ? '다른 검색어로 찾아보세요.' : video
        ? '영상 기록에서 출처와 라운드별 행동을 입력하세요.'
        : '경기 기록을 눌러 종료한 경기를 남기세요. 당시의 선택을 라운드별로 돌아볼 수 있어요.'}</p>
    </div>}
    <div className="rj-list">
      {filtered.map(entry => <button type="button" key={entry.id} className="rj-row" onClick={() => open(entry)}>
        {entry.video ? <span className={`rj-badge ${eligibleVideo(entry) ? 'good' : ''}`}>{eligibleVideo(entry) ? '검수 완료' : '미검수 · 비공개'}</span>
          : <span className={`rj-rank ${entry.rank! <= 4 ? 'good' : ''}`}>{entry.rank}위</span>}
        <span className="rj-row-main"><strong>{entry.video ? `${entry.video.channel} · ${entry.video.player}` : entry.deck}</strong>
          <span className="rj-muted">{entry.date} · 패치 {entry.patch} · {entry.video?.match && `${entry.video.match} · `}라운드 {entry.rounds.length}개</span>
        </span>
        <span className="rj-go">복기<Icon name="arrow" size={16} /></span>
      </button>)}
    </div>
  </section>;
}

function ObservationNotes({ row }: { row: Observation }) {
  return <dl className="rj-notes">{observations.map(({ key, label }) => row[key] &&
    <div key={key}><dt>{label}</dt><dd>{key==='action' && row.evidence && <b>{row.evidence} · </b>}{row[key]}</dd></div>)}</dl>;
}

function Summary({ row }: { row: Observation }) {
  return <>
    <p className="rj-muted">{metrics.filter(({ key }) => row[key] !== null)
      .map(({ label, key }) => `${label} ${row[key]}`).join(' · ')}</p>
    <ObservationNotes row={row} />
  </>;
}

function DecisionCosts({row,patch}:{row:Observation;patch:string}) {
  const {gold,level,round}=row;
  if (gold===null || level===null || row.hp===0 || !supportedPatch(patch)) return null;
  const state={gold,level,round,effect:'normal' as const};
  if (!budget(state,0,0,0)) return null;
  const options=[
    {label:'저축',rolls:0,xp:0},
    {label:'리롤 1회',rolls:1,xp:0},
    ...(level<10 ? [{label:'경험치 4 구매',rolls:0,xp:4}] : []),
  ];
  return <details className="rj-past">
    <summary>이때의 {gold}골드로 선택 비교</summary>
    <p className="rj-muted">기록한 금액이 행동 전 잔액이고 일반 상점이 열려 있었다는 가정이에요. 기물 매매·증강·자연 수입은 제외해요.</p>
    <dl className="rj-notes">{options.map(option=>{
      const {balance,interest}=budget(state,0,option.rolls,option.xp)!;
      return <div key={option.label}><dt>{option.label}</dt><dd>{balance<0 ? `${-balance}골드 부족` : `잔액 ${balance} · 이자 ${interest}`}</dd></div>;
    })}</dl>
  </details>;
}

function RecordedPosition({row,practice}:{row:Observation;practice?:()=>void}) {
  const [selected,select]=useState<number>();
  if (!row.board) return null;
  if (!readableBoard(row.board)) return <p>이 전장은 다른 자료 버전으로 저장되어 있어요.</p>;
  const {units,loose}=row.board;
  const piece=units.find(u=>u.cell===selected);
  const bench=units.filter(u=>u.cell===null);
  const groups=rosterGroups(units.filter(u=>u.cell!==null).map(u=>u.characterId));
  return <div className="rj-position lab-board rj-stack">
    <h3>직접 기록한 전장</h3>
    <Board readonly units={units} champions={champions} items={items} selectedId={piece?.instanceId}
      onCell={cell=>select(cell===selected?undefined:cell)}/>
    {units.length>bench.length && <p className="rj-muted" aria-live="polite">{piece
      ? [name(piece.characterId),`${piece.starLevel}성`,...piece.itemIds.map(id=>items.get(id)!.name)].join(' · ')
      : '기물을 누르면 기록한 성급과 장비를 볼 수 있어요.'}</p>}
    {!!bench.length && <p>대기석 · {bench.map(u=>[name(u.characterId),`${u.starLevel}성`,...u.itemIds.map(id=>items.get(id)!.name)].join(' ')).join(' / ')}</p>}
    {!!loose.length && <p>보관함 · {loose.map(id=>items.get(id)!.name).join(' / ')}</p>}
    {!!groups.length && <p>전장 공통 특성 인원 · {groups.map(g=>`${g.label} ${g.count}명`).join(' / ')}</p>}
    {practice ? <button className="button" onClick={practice}>이 시점으로 상황 연습</button>
      : <p className="rj-muted">남은 체력·골드·레벨을 기록한 경기와 검수한 영상을 연습할 수 있어요.</p>}
  </div>;
}

function Analysis({ observed, patch, practice }: { observed: Observation[]; patch:string;practice?:()=>void }) {
  const { current, previous, question, total, count } = analyseObserved(observed);
  return <section className="rj-panel rj-stack" aria-label="시점별 분석">
    <div>
      <h2>{current.round} 시점 분석 {current.timestamp && <span className="rj-badge">{current.timestamp}</span>}</h2>
      <p className="rj-muted">이 시점까지 관측한 라운드 {observed.length}개 기준 · 빈칸은 추정하지 않아요.</p>
    </div>
    <div className="rj-numbers">
      {metrics.map(({ key, label }) => {
        const delta = difference(current[key], previous?.[key]);
        return <div key={key}><span>{label}</span><strong>{current[key] ?? '—'}</strong>
          {delta !== null && <small>{signed(delta)}</small>}</div>;
      })}
    </div>
    {previous && <p className="rj-muted">작은 숫자는 직전 기록({previous.round}) 대비 변화예요.</p>}
    <ObservationNotes row={current} />
    <RecordedPosition row={current} practice={practice}/>
    <DecisionCosts row={current} patch={patch}/>
    <div className="rj-callout">
      <h3>돌아볼 질문</h3>
      <p>{question}</p>
      {count > 0 && <p className="rj-muted">리롤을 기록한 {count}개 라운드에서 총 {total}회 사용했어요.</p>}
    </div>
    {previous && <details className="rj-past">
      <summary>이전 관측 다시 보기</summary>
      {observed.slice(0, -1).map(row => <div className="rj-section" key={row.round}>
        <h3>{row.round} {row.timestamp}</h3><Summary row={row} />
      </div>)}
    </details>}
  </section>;
}

function Comparisons({ cases, mine }: { cases: ReturnType<typeof similarCases>;mine?:Observation }) {
  return <section className="rj-panel rj-stack" aria-label="같은 패치 유사 사례">
    <h2>같은 패치 유사 사례</h2>
    <details className="rj-past"><summary>비교 기준</summary>
      <p className="rj-muted">이전 기록의 같은 라운드에서 체력 ±15, 골드 ±20, 레벨 ±1 이내 최대 3개예요. 같은 날은 두 시각이 있어야 해요. 출전·랭크 근거와 직접 관측이 있는 검수 영상을 우선해요.</p>
    </details>
    {cases.length === 0 && <p>비교할 기록이 없어요. 세 수치가 모두 필요해요.</p>}
    {cases.map(({ id, video, date, other, expert, hp, gold, level }) => <article key={id} className="rj-section">
      <h3>{video ? `검수 영상 · ${video.channel} · ${video.player}` : '내 경기'} · {date}</h3>
      {expert && video && mine && <div className="rj-callout">
        <h3>{mine.round} 판단 비교 · {video.qualification} 근거 수동 검수</h3>
        <p>나 · {mine.action || '행동 미기록'}</p>
        <p>{video.player} · {other.evidence} · {other.action}</p>
        {mine.rerolls!==null && other.rerolls!==null && <p>나의 리롤 · 선수 대비 {signed(mine.rerolls-other.rerolls)}회</p>}
        <p className="rj-source">{video.match} · {video.proof}</p>
      </div>}
      {video && <p className="rj-source">{video.url} · {other.timestamp}</p>}
      <p className="rj-notice">현재 기록 대비 체력 {signed(hp)} · 골드 {signed(gold)} · 레벨 {signed(level)}</p>
      <Summary row={other} />
    </article>)}
  </section>;
}

function Outcome({ entry, index }: { entry: JournalEntry; index: number }) {
  const [shown, setShown] = useState(false);
  return <section className="rj-outcome">
    <button type="button" className="button" aria-expanded={shown} onClick={() => setShown(!shown)}>
      이후 결과 {shown ? '닫기' : '보기'}<Icon name="chevron" size={16} />
    </button>
    {shown && <div className="rj-panel rj-stack">
      <h2>최종 순위 {entry.rank ? `${entry.rank}위` : '미기록'} · 최종 덱 {entry.deck || '미기록'}</h2>
      {entry.notes && <p className="rj-note">경기 메모 · {entry.notes}</p>}
      {entry.rounds.map((row, i) => (i > index || row.interpretation || row.combat || row.commentary) && <article className="rj-section" key={row.round}>
        <h3>{row.round} {row.timestamp}</h3>
        {i > index && <Summary row={row} />}
        {row.combat && <p className="rj-note">전투 결과 · {row.combat}</p>}
        {row.commentary && <p className="rj-note">발언·해설 · {row.commentary}</p>}
        {row.interpretation && <p className="rj-note">사후 해석 · {row.interpretation}</p>}
      </article>)}
    </div>}
  </section>;
}

function Replay({ entry, entries, close, edit, remove }: {
  entry: JournalEntry; entries: JournalEntry[]; close: () => void; edit: () => void; remove: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [drill, setDrill] = useState<Situation>();
  const observed = observedThrough(entry.rounds, index);
  const current = observed.at(-1);
  const exercise=(!entry.video || eligibleVideo(entry)) ? rehearsal(observed,entry.patch) : undefined;
  if (drill) return <>
    <button className="button" onClick={()=>{setDrill(undefined);window.scrollTo(0,0);}}>복기로 돌아가기 · {drill.round}</button>
    <CoachingLab recorded={drill}/>
  </>;
  return <div className="rj-stack">
    <div className="rj-line">
      <button className="button ghost" onClick={close}><Icon name="undo" size={16} />목록으로</button>
      <span className="rj-spacer" />
      <button className="button" onClick={edit}>수정</button>
      <button className="button ghost danger-text" onClick={remove}><Icon name="trash" size={16} />삭제</button>
    </div>
    <div>
      <h2>{entry.video ? `${entry.video.channel} · ${entry.video.player}` : '내 경기'} · {entry.date} · 패치 {entry.patch}</h2>
      {entry.video && <p className="rj-source">{eligibleVideo(entry) ? '검수 완료' : '미검수 · 비공개'} · {entry.video.url}</p>}
      {entry.video?.match && <p className="rj-source">{[entry.video.match,entry.video.qualification,entry.video.proof].filter(Boolean).join(' · ')}</p>}
    </div>
    {current ? <>
      <div className="rj-steps" role="group" aria-label="라운드 이동">
        {observed.map((row, i) => <button type="button" className="button" key={row.round}
          aria-pressed={i === index} onClick={() => setIndex(i)}>{row.round}</button>)}
        <button type="button" className="button" disabled={index === entry.rounds.length - 1}
          onClick={() => setIndex(index + 1)}>다음 라운드<Icon name="arrow" size={16} /></button>
      </div>
      <div className="rj-columns">
        <Analysis key={index} observed={observed} patch={entry.patch}
          practice={exercise && (()=>{setDrill(exercise);window.scrollTo(0,0);})}/>
        <Comparisons cases={similarCases(entries, entry, current)} mine={entry.video?undefined:current}/>
      </div>
    </> : <p className="rj-callout">아직 라운드 기록이 없어요. 수정에서 라운드를 추가하면 당시 상황을 복기할 수 있어요.</p>}
    <Outcome key={index} entry={entry} index={index} />
  </div>;
}

function Growth({ entries }: { entries: JournalEntry[] }) {
  const [patch, setPatch] = useState('');
  const [round, setRound] = useState('');
  const patches=[...new Set(entries.map(entry=>entry.patch))];
  if (patch && !patches.includes(patch)) setPatch('');
  const games = patch ? entries.filter(entry => entry.patch === patch) : entries;
  const stats = performanceOf(games);
  const focus=practiceFocus(games);
  if (!stats) return <div className="rj-empty"><h2>아직 집계할 경기가 없어요</h2><p>내 경기에서 종료한 경기를 기록해 주세요.</p></div>;
  const size = Math.min(5, Math.floor(games.length / 2));
  const recent = performanceOf(games.slice(0, size));
  const previous = performanceOf(games.slice(size, size * 2));
  const byDeck = new Map<string, JournalEntry[]>();
  for (const game of games) {
    if (!byDeck.has(game.deck)) byDeck.set(game.deck, []);
    byDeck.get(game.deck)!.push(game);
  }
  const rounds = games.flatMap(game => game.rounds);
  const labels = [...new Set(rounds.map(row => row.round))].sort();
  const selected = labels.includes(round) ? round : labels[0];
  const rows = rounds.filter(row => row.round === selected);
  return <section className="rj-stack" aria-label="개인 성장 통계">
    <div className="rj-line">
      <p className="rj-muted rj-spacer">직접 기록한 내 경기만 집계해요. 같은 날짜는 시각을 적은 최신 경기부터 표시해요.</p>
      <select aria-label="통계 패치" value={patch} onChange={event => setPatch(event.target.value)}>
        <option value="">전체 패치</option>
          {patches.map(value => <option key={value} value={value}>{value}</option>)}
      </select>
    </div>
    <div className="rj-numbers">
      <div><span>기록 경기</span><strong>{stats.count}판</strong></div>
      <div><span>평균 순위</span><strong>{stats.average.toFixed(2)}위</strong></div>
      <div><span>4위 이내</span><strong>{stats.topFour}%</strong></div>
      <div><span>1위 횟수</span><strong>{stats.wins}회</strong></div>
    </div>
    {focus && <div className="rj-callout"><h3>반복된 상황 · {focus.label} {focus.count}판</h3>
      <p>연습 목표 · {focus.goal}</p><small>라운드를 적은 기록에서 찾은 패턴이에요. 패배 원인으로 단정할 수 없어요.</small></div>}
    <div className="rj-columns">
      <section className="rj-panel rj-stack">
        <h2>최근 순위 · 최신순</h2>
        <div className="rj-steps">{games.slice(0, 10).map(game =>
          <span key={game.id} className={`rj-rank ${game.rank! <= 4 ? 'good' : ''}`}>{game.rank}위</span>)}</div>
        {recent && previous ? <p>최근 {size}판 평균 {recent.average.toFixed(2)}위 · 이전 {size}판 평균 {previous.average.toFixed(2)}위</p>
          : <p className="rj-muted">두 경기부터 최근 순위 변화를 비교해요.</p>}
        {!!rows.length && <>
          <div className="rj-line rj-section">
            <h3 className="rj-spacer">라운드별 평균</h3>
            <select aria-label="통계 라운드" value={selected} onChange={event => setRound(event.target.value)}>
              {labels.map(label => <option key={label}>{label}</option>)}
            </select>
          </div>
          <dl className="rj-notes">{metrics.map(({ key, label }) => {
            const values = rows.flatMap(row => row[key] === null ? [] : [row[key]]);
            return <div key={key}><dt>{label}</dt><dd>{values.length
              ? `${(values.reduce((sum, n) => sum + n, 0) / values.length).toFixed(1)} · ${values.length}판` : '미기록'}</dd></div>;
          })}</dl>
        </>}
      </section>
      <section className="rj-panel rj-stack">
        <h2>덱별 성적</h2>
        {[...byDeck].sort((a, b) => b[1].length - a[1].length).map(([name, group]) => {
          const result = performanceOf(group)!;
          return <div className="rj-section" key={name}><h3>{name}</h3>
            <p className="rj-muted">{result.count}판 · 평균 {result.average.toFixed(2)}위 · 4위 이내 {result.topFour}%</p></div>;
        })}
      </section>
    </div>
  </section>;
}

export function ReplayStudio() {
  const [journal, setJournal] = useState(loadJournal);
  const [tab, setTab] = useState<Tab>('mine');
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<{ entry: JournalEntry | null; revision: number }>({ entry:null, revision:0 });
  const { entry:selected, revision } = selection;
  // A dialog keeps its original version even when the read-only view refreshes.
  const [editor, setEditor] = useState<{initial:JournalEntry; editing:boolean} | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<JournalEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [notice, setNotice] = useState('');
  const video = tab === 'videos';
  const entries = journal.entries.filter(entry => !!entry.video === video);
  useLayoutEffect(() => {
    function refresh(event?: StorageEvent) {
      if (event && event.key !== null && event.key !== journalKey) return;
      const latest = loadJournal();
      setJournal(previous => previous.raw === latest.raw && previous.error === latest.error ? previous : latest);
      setSelection(current => {
        if (!current.entry) return current;
        const entry = latest.entries.find(row => row.id === current.entry!.id) ?? null;
        return JSON.stringify(entry) === JSON.stringify(current.entry) ? current : { entry, revision:current.revision + 1 };
      });
      if (event) setNotice('');
    }
    window.addEventListener('storage', refresh);
    // React Activity suspends effects while the game is running.
    refresh();
    return () => window.removeEventListener('storage', refresh);
  }, []);
  function goTo(entry: JournalEntry | null, message = '') {
    setNotice(message);
    setSelection(current => ({entry, revision:current.revision + 1}));
    window.scrollTo(0, 0);
  }
  async function save(entry: JournalEntry) {
    if (!editor) return;
    setJournal(await saveJournal(editor.editing ? editor.initial : null, entry, editor.editing ? 'edit' : 'add'));
    setEditor(null);
    setQuery('');
    goTo(entry, '이 기기에 기록을 저장했어요.');
  }
  async function remove() {
    if (!confirmDelete || deleting) return;
    setDeleting(true);
    try {
      setJournal(await saveJournal(confirmDelete, confirmDelete, 'delete'));
      setConfirmDelete(null);
      goTo(null, '기록을 삭제했어요.');
    } catch (reason) { setDeleteError(errorText(reason)); }
    finally { setDeleting(false); }
  }
  return <section className="replay-studio rj-stack" aria-label="전적과 복기">
    <header className="rj-header">
      <div>
        <h1>전적과 복기</h1>
        <p className="rj-muted">이 기기에 직접 저장한 기록이에요. 공인 자동 전적이 아니에요.</p>
      </div>
      {!selected && !journal.error && tab !== 'growth' && <button className="button primary"
        onClick={() => setEditor({initial:blankEntry(video),editing:false})}><Icon name="plus" />{video ? '영상 기록' : '경기 기록'}</button>}
    </header>
    {journal.error ? <div className="rj-panel rj-stack">
      <p role="alert" className="rj-error">{journal.error}</p>
      <button className="button" onClick={() => setJournal(loadJournal())}>다시 읽기</button>
    </div> : <>
      {notice && <p className="rj-notice" role="status">{notice}</p>}
      {selected ? <Replay key={revision} entry={selected} entries={journal.entries} close={() => goTo(null)}
        edit={() => setEditor({initial:selected,editing:true})} remove={() => { setDeleteError(''); setConfirmDelete(selected); }} /> : <>
        <div className="rj-tabs" role="group" aria-label="기록 종류">
          {(Object.keys(tabs) as Tab[]).map(key => <button key={key} aria-pressed={key === tab}
            onClick={() => { setTab(key); setQuery(''); setNotice(''); }}>{tabs[key]}</button>)}
        </div>
        {tab === 'growth' ? <Growth entries={entries} />
          : <RecordList entries={entries} video={video} query={query} search={setQuery} open={entry => goTo(entry)} />}
      </>}
    </>}
    {editor && <EntryEditor {...editor} onSave={save} onClose={() => setEditor(null)} />}
    {confirmDelete && <Modal title="기록을 삭제할까요?" onClose={() => { if (!deleting) setConfirmDelete(null); }}>
      <p>{confirmDelete.date} 기록과 라운드별 메모를 이 기기에서 지워요. 삭제하면 되돌릴 수 없어요.</p>
      {deleteError && <p className="rj-error" role="alert">{deleteError}</p>}
      <div className="modal-actions">
        <button className="button ghost" disabled={deleting} onClick={() => setConfirmDelete(null)}>취소</button>
        <button className="button danger" disabled={deleting} onClick={remove}>{deleting?'삭제 중…':'기록 삭제'}</button>
      </div>
    </Modal>}
  </section>;
}
