import { validateDeck } from './model';
import { champions, items, name } from './guide-index';
import { fieldSlots, guideRelease } from './set19-guide';
import { rounds } from './level-path';
import type { Situation } from './coach';

type RecordedBoard = Pick<Situation, 'units' | 'loose'> & { releaseId: string };
export const evidenceTypes = ['구매', '판매', '배치', '대기석', '장비 착용', '리롤', '레벨업', '합성'] as const;
export const expertise = ['대회 출전', '상위 랭크'] as const;
export type Observation = {
  round: string;
  hp: number | null;
  gold: number | null;
  level: number | null;
  rerolls: number | null;
  units: string;
  items: string;
  position: string;
  action: string;
  evidence?: typeof evidenceTypes[number];
  bench: string;
  stars: string;
  traits: string;
  augments: string;
  timestamp: string;
  board?: RecordedBoard;
};

export type JournalRound = Observation & { interpretation: string; combat: string; commentary?:string };
type Video = {
  url: string;
  channel: string;
  player: string;
  match?: string;
  qualification?: typeof expertise[number];
  proof?: string;
  rightsConfirmed: boolean;
  reviewed: boolean;
};
export type JournalEntry = {
  id: string;
  date: string;
  time?: string;
  patch: string;
  deck: string;
  rank: number | null;
  rounds: JournalRound[];
  notes: string;
  video: Video | null;
};

export const journalKey = 'tftgg.round-journal.v1';
export const maxRounds = rounds.length;
export const supportedPatch = (patch:string) => /^19\.[12]$/.test(patch.trim());
export const metrics = [
  { key: 'hp', label: '체력', min: 0, max: 200 },
  { key: 'gold', label: '골드', min: 0, max: 999 },
  { key: 'level', label: '레벨', min: 1, max: 10 },
  { key: 'rerolls', label: '리롤 횟수', min: 0, max: 999 },
] as const;
export const extraObservations = [
  { key: 'bench', label: '대기석' }, { key: 'stars', label: '성급' },
  { key: 'traits', label: '시너지' }, { key: 'augments', label: '증강' },
] as const;
export const observations = [
  { key: 'units', label: '기물' }, { key: 'items', label: '장비' },
  { key: 'position', label: '배치' }, { key: 'action', label: '관측한 행동' },
  ...extraObservations,
] as const;

export function localDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function blankRound(): JournalRound {
  return {
    round: '', hp: null, gold: null, level: null, rerolls: null,
    units: '', items: '', position: '', action: '', interpretation: '', timestamp: '',
    bench: '', stars: '', traits: '', augments: '', combat: '',
  };
}

export function blankEntry(video: boolean): JournalEntry {
  return {
    id: crypto.randomUUID(), date: localDate(), patch: '', deck: '', rank: null,
    notes: '', rounds: [blankRound()],
    video: video ? { url: '', channel: '', player: '', rightsConfirmed: false, reviewed: false } : null,
  };
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('기록 형식을 확인해 주세요.');
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string, limit: number, required = false) {
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) {
    throw new Error(`${label} 항목을 확인해 주세요. (최대 ${limit}자)`);
  }
  return value.trim();
}

function numberField(value: unknown, label: string, min: number, max: number) {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label} 항목은 ${min}~${max} 사이의 정수로 입력해 주세요.`);
  }
  return value;
}

function youtubeUrl(value: unknown) {
  const source = text(value, '유튜브 URL', 2048, true);
  const invalid = new Error('유튜브 영상의 HTTPS 주소를 확인해 주세요.');
  let url: URL;
  try { url = new URL(source); } catch { throw invalid; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) throw invalid;
  let id: string | null | undefined;
  if (url.hostname === 'youtu.be') id = /^\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) {
    id = url.pathname === '/watch' ? url.searchParams.get('v')
      : /^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  }
  if (!id || !/^[\w-]{11}$/.test(id)) throw invalid;
  return `https://www.youtube.com/watch?v=${id}`;
}

function parseVideo(value: unknown): Video | null {
  if (value === null) return null;
  const video = object(value);
  const { rightsConfirmed, reviewed } = video;
  if (typeof rightsConfirmed !== 'boolean' || typeof reviewed !== 'boolean' || (reviewed && !rightsConfirmed)) {
    throw new Error('영상 권한과 검수 상태를 확인해 주세요.');
  }
  const match=text(video.match ?? '', '경기 구분', 120);
  const qualification=expertise.find(role=>role===video.qualification);
  const proof=text(video.proof ?? '', '출전·순위 근거', 1024);
  if (video.qualification && !qualification) throw new Error('선수 근거 유형을 확인해 주세요.');
  if (proof) {
    const link=URL.canParse(proof) ? new URL(proof) : null;
    if (!link || link.protocol!=='https:' || link.username || link.password || link.search || link.hash || link.port) {
      throw new Error('출전·순위 근거는 쿼리와 인증 정보가 없는 HTTPS 주소로 입력하세요.');
    }
  }
  if (reviewed && (qualification || proof) && !(match && qualification && proof)) {
    throw new Error('선수 비교에는 경기 구분, 근거 유형과 출전·순위 근거 주소가 모두 필요해요.');
  }
  return {
    url: youtubeUrl(video.url), channel: text(video.channel, '채널', 100, true),
    player: text(video.player, '플레이어', 100, true), match, qualification, proof, rightsConfirmed, reviewed,
  };
}

function seconds(timestamp: string) {
  if (!/^(?:\d{1,2}:[0-5]\d|\d{1,3}):[0-5]\d$/.test(timestamp)) {
    throw new Error('타임스탬프를 분:초 또는 시:분:초 형식으로 입력해 주세요.');
  }
  return timestamp.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

function parseBoard(value: unknown, level: number | null): RecordedBoard {
  const row = object(value);
  const { units, releaseId } = validateDeck({ name:'라운드', notes:'', releaseId:row.releaseId, units:row.units });
  const field = units.filter(unit => unit.cell !== null).length;
  if (!level || field > level || units.length - field > 9) throw new Error('전장 인원과 레벨, 대기석 수를 확인해 주세요.');
  if (units.some(unit => unit.starLevel > 3 || unit.itemIds.length > 3) ||
      !Array.isArray(row.loose) || row.loose.length > 128 ||
      row.loose.some(id => typeof id !== 'string' || !id.trim() || id.length > 160)) {
    throw new Error('라운드의 성급이나 장비를 확인해 주세요.');
  }
  return { units, releaseId, loose:[...row.loose] };
}

// Retain old snapshots when a catalog changes. Never substitute an unknown ID.
export function readableBoard(board: RecordedBoard) {
  return board.releaseId === guideRelease && board.units.every(unit =>
    champions.has(unit.characterId) && unit.itemIds.every(id => items.has(id))) && board.loose.every(id => items.has(id));
}

export function rehearsal(observed: Observation[], patch:string): Situation | undefined {
  const at = observed.at(-1);
  if (!at) return;
  const { hp, gold, level, round, board } = at;
  if (!supportedPatch(patch) || !board || !readableBoard(board) || !hp || gold === null || !level || fieldSlots(board.units)>level) return;
  return {
    round, hp, gold, level, streak:0, damage:0, effect:observed.some(row=>row.augments) ? 'special' : 'normal',
    units:structuredClone(board.units), loose:[...board.loose],
  };
}

function parseRound(value: unknown, index: number, video: boolean): JournalRound {
  const row = object(value);
  const round = text(row.round, '라운드', 3);
  if (!rounds.some(candidate => candidate.id === round)) throw new Error(`${index + 1}번째 라운드를 일반 모드 스테이지-라운드 형식으로 입력해 주세요. (1-1~1-4, 2-1~8-7)`);
  const result = blankRound();
  result.round = round;
  for (const { key, label, min, max } of metrics) {
    result[key] = numberField(row[key], `${round} ${label}`, min, max);
  }
  if (row.board !== undefined) result.board = parseBoard(row.board, result.level);
  for (const { key, label } of observations) {
    if (row[key] === undefined && extraObservations.some(field => field.key === key)) continue;
    result[key] = text(row[key], `${round} ${label}`, 500, video && key === 'action');
  }
  if (!metrics.some(({ key }) => result[key] !== null) && !observations.some(({ key }) => result[key])) {
    throw new Error(`${round}에 관측한 수치나 행동을 한 가지 이상 입력해 주세요.`);
  }
  result.interpretation = text(row.interpretation, `${round} 사후 해석`, 1000);
  if (row.combat !== undefined) result.combat = text(row.combat, `${round} 전투 결과`, 500);
  if (video) {
    result.timestamp = text(row.timestamp, `${round} 타임스탬프`, 8, true);
    result.evidence=evidenceTypes.find(type=>type===row.evidence);
    if (row.evidence && !result.evidence) throw new Error(`${round}에서 직접 확인한 행동 유형을 선택하세요.`);
    result.commentary=text(row.commentary ?? '',`${round} 발언·해설`,500);
  }
  return result;
}

export function parseEntry(value: unknown): JournalEntry {
  const entry = decodeEntry(value);
  if (entry.date > localDate()) throw new Error('오늘까지의 유효한 날짜를 입력해 주세요.');
  if (entry.rounds.some(row=>row.board && fieldSlots(row.board.units)>(row.level ?? 0))) {
    throw new Error('전장 인원과 레벨을 확인하세요. 내셔 남작은 두 칸을 써요.');
  }
  return entry;
}

// A timezone or clock change must not invalidate an already saved calendar day.
function decodeEntry(value: unknown): JournalEntry {
  const entry = object(value);
  const id = text(entry.id, '기록 ID', 64, true);
  const video = parseVideo(entry.video);
  const date = text(entry.date, '날짜', 10, true);
  const parsed = Date.parse(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed)
      || new Date(parsed).toISOString().slice(0, 10) !== date) {
    throw new Error('오늘까지의 유효한 날짜를 입력해 주세요.');
  }
  const patch = text(entry.patch, '패치', 32, true);
  const time = entry.time===undefined?'':text(entry.time,'경기 시각',5);
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('경기 시각을 시:분으로 입력해 주세요.');
  const deck = text(entry.deck, '최종 덱', 100, !video);
  const rank = numberField(entry.rank, '최종 순위', 1, 8);
  if (rank === null && !video) throw new Error('최종 순위를 입력해 주세요.');
  if (!Array.isArray(entry.rounds) || entry.rounds.length > maxRounds || (video && !entry.rounds.length)) {
    throw new Error(`영상은 라운드가 필요하며, 한 경기당 최대 ${maxRounds}개까지 기록할 수 있어요.`);
  }
  const rounds = entry.rounds.map((item, i) => parseRound(item, i, !!video))
    .sort((a, b) => a.round.localeCompare(b.round));
  if (!supportedPatch(patch) && rounds.some(row => row.board)) {
    throw new Error('전장 기록은 패치 19.1·19.2에서만 지원해요. 패치를 확인하거나 전장 기록을 빼 주세요.');
  }
  let previousTime = -1;
  for (const [index, row] of rounds.entries()) {
    if (row.round === rounds[index - 1]?.round) throw new Error(`${row.round} 라운드가 중복됐어요.`);
    if (video) {
      const time = seconds(row.timestamp);
      if (time <= previousTime) throw new Error('라운드 순서에 맞춰 타임스탬프를 늘려 주세요.');
      previousTime = time;
    }
  }
  return { id, date, time, patch, deck, rank, rounds, notes: text(entry.notes, '경기 메모', 2000), video };
}

type Journal = { entries: JournalEntry[]; raw: string | null; error: string };
export function loadJournal(): Journal {
  let raw: string | null;
  try { raw = localStorage.getItem(journalKey); }
  catch { return { entries: [], raw: null, error: '이 기기의 저장소에 접근할 수 없어요. 저장 권한을 확인해 주세요.' }; }
  if (raw === null) return { entries: [], raw, error: '' };
  try {
    const data = object(JSON.parse(raw));
    if (data.version !== 1 || !Array.isArray(data.entries)) throw new Error();
    const entries = data.entries.map(decodeEntry);
    if (new Set(entries.map(row => row.id)).size !== entries.length) throw new Error();
    return { entries, raw, error: '' };
  } catch {
    return { entries: [], raw, error: '기기 기록의 형식이나 버전을 확인할 수 없어 덮어쓰기를 막았어요.' };
  }
}

// Compare the edited entry inside the origin-wide lock. Unrelated additions,
// edits and deletions from another window must survive a stale editor.
export async function saveJournal(prior: JournalEntry | null, entry: JournalEntry, action: 'add' | 'edit' | 'delete'): Promise<Journal> {
  if (!navigator.locks) throw new Error('이 환경에서는 창 간 기록을 안전하게 저장할 수 없어요. 최신 브라우저 또는 앱을 사용해 주세요.');
  const failure = '기기에 저장하지 못했어요. 저장 공간과 권한을 확인해 주세요.';
  try {
    return await navigator.locks.request(journalKey, { signal: AbortSignal.timeout(5000) }, () => {
      const latest = loadJournal();
      if (latest.error) throw new Error(latest.error);
      const existing = latest.entries.find(row => row.id === entry.id);
      if (action === 'add' ? existing : !prior || JSON.stringify(existing) !== JSON.stringify(prior)) {
        throw new Error('다른 창에서 이 기록이 바뀌었어요. 입력한 내용을 복사한 뒤 새로고침해 주세요.');
      }
      const entries = action === 'delete' ? latest.entries.filter(row => row.id !== entry.id)
        : action === 'edit' ? latest.entries.map(row => row.id === entry.id ? entry : row) : [entry, ...latest.entries];
      entries.sort((a, b) => b.date.localeCompare(a.date) || (b.time ?? '').localeCompare(a.time ?? ''));
      const raw = JSON.stringify({ version: 1, entries });
      localStorage.setItem(journalKey, raw);
      if (localStorage.getItem(journalKey) !== raw) throw new Error(failure);
      return { entries, raw, error: '' };
    });
  } catch (error) {
    if (error instanceof DOMException) {
      throw new Error(error.name === 'TimeoutError' ? '다른 창의 저장이 길어지고 있어요. 잠시 후 다시 시도해 주세요.' : failure);
    }
    throw error;
  }
}

export function matchesQuery(entry: JournalEntry, query: string) {
  const fields = [entry.date, entry.patch, entry.deck, entry.rank && `${entry.rank}위`, entry.notes,
    entry.video?.channel, entry.video?.player, entry.video?.url, entry.video?.match, entry.video?.qualification,
    ...entry.rounds.flatMap(row => [row.round, row.timestamp, row.interpretation, row.combat, row.commentary, row.evidence, ...observations.map(({ key }) => row[key]),
      ...row.board?.units.flatMap(u => [champions.has(u.characterId) ? name(u.characterId) : u.characterId, ...u.itemIds.map(id => items.get(id)?.name)]) ?? [],
      ...row.board?.loose.map(id => items.get(id)?.name) ?? []])];
  return fields.join(' ').toLowerCase().includes(query.trim().toLowerCase());
}

// Retrospective notes and match results never enter the analysis or distance calculation.
export function observedThrough(rounds: JournalRound[], index: number): Observation[] {
  return rounds.slice(0, index + 1).map(({ interpretation, combat, commentary, ...observed }) => observed);
}

export function difference(current: number | null, previous: number | null | undefined) {
  return current === null || previous == null ? null : current - previous;
}

export function analyseObserved(observed: Observation[]) {
  const current = observed.at(-1)!;
  const previous = observed.at(-2);
  const hp = difference(current.hp, previous?.hp);
  const gold = difference(current.gold, previous?.gold);
  const level = difference(current.level, previous?.level);
  const rolls = observed.flatMap(row => row.rerolls === null ? [] : [row.rerolls]);
  const total = rolls.reduce((sum, count) => sum + count, 0);
  let question = '이때 확인한 정보로 어떤 선택지를 고려했나요?';
  if (hp !== null && hp < 0 && gold !== null && gold > 0) {
    question = `체력이 ${-hp} 줄고 골드가 ${gold} 늘었어요. 저축과 전력 보강 중 무엇을 우선했나요?`;
  } else if (level !== null && level > 0) {
    question = `레벨이 ${level} 올랐어요. 추가한 기물이 배치와 역할을 어떻게 바꿨나요?`;
  } else if (current.rerolls) {
    question = `이 라운드에서 ${current.rerolls}회 리롤했어요. 목표 기물과 멈출 기준을 정해 두었나요?`;
  } else if (hp !== null && hp < 0) {
    question = `직전 기록보다 체력이 ${-hp} 줄었어요. 전열과 주력 기물의 위치를 조정할 여지가 있었나요?`;
  } else if (current.gold !== null) {
    question = `남은 ${current.gold}골드를 저축하거나 사용할 때 어떤 기준을 세웠나요?`;
  }
  return { current, previous, question, total, count: rolls.length };
}

export function eligibleVideo(entry: JournalEntry) {
  return !!entry.video?.rightsConfirmed && entry.video.reviewed;
}

export function similarCases(entries: JournalEntry[], selected: Pick<JournalEntry, 'patch' | 'id' | 'date' | 'time'>, at: Observation) {
  return entries.flatMap(entry => {
    if (entry.id === selected.id || entry.patch.toLowerCase() !== selected.patch.toLowerCase()
      || entry.date > selected.date || (entry.video && !eligibleVideo(entry))
      || (entry.date===selected.date && (!entry.time || !selected.time || entry.time>=selected.time))) return [];
    const index = entry.rounds.findIndex(row => row.round === at.round);
    if (index < 0) return [];
    const other = observedThrough(entry.rounds, index)[index];
    const hp = difference(other.hp, at.hp);
    const gold = difference(other.gold, at.gold);
    const level = difference(other.level, at.level);
    if (hp === null || gold === null || level === null || Math.abs(hp) > 15 || Math.abs(gold) > 20 || Math.abs(level) > 1) return [];
    const distance = Math.abs(hp) / 15 + Math.abs(gold) / 20 + Math.abs(level);
    // A checked video alone is not evidence of expertise or a specific play.
    const expert=!!(entry.video?.qualification && entry.video.match && entry.video.proof && other.evidence && other.action);
    return [{ id: entry.id, date: entry.date, video: entry.video, other, expert, distance, hp, gold, level }];
  }).sort((a, b) => Number(b.expert)-Number(a.expert) || a.distance - b.distance || b.date.localeCompare(a.date)).slice(0, 3);
}

// Repeated signals are questions to investigate, not proven causes of a loss.
export function practiceFocus(games:JournalEntry[]) {
  const signals=[
    {label:'체력이 줄면서 저축한 경기',goal:'다음에는 같은 라운드에서 저축과 앞줄 보강 비용을 비교해요.',
      check:(r:Observation,p?:Observation)=>(difference(r.hp,p?.hp) ?? 0)<0 && (difference(r.gold,p?.gold) ?? 0)>0},
    {label:'한 라운드 5회 이상 리롤한 경기',goal:'리롤을 시작하기 전에 남길 골드와 멈출 조건을 적어 봐요.',
      check:(r:Observation)=>(r.rerolls ?? 0)>=5},
    {label:'체력 30 이하에서 40골드 이상 보유한 경기',goal:'다음 패배 전에 어떤 보강이 가능했는지 비교해요.',
      check:(r:Observation)=>r.hp!==null && r.hp<=30 && (r.gold ?? 0)>=40},
  ];
  return signals.map(s=>({...s,count:games.filter(game=>!game.video && game.rounds.some((r,i)=>s.check(r,game.rounds[i-1]))).length}))
    .filter(s=>s.count>=2).sort((a,b)=>b.count-a.count)[0];
}

export function performanceOf(entries: JournalEntry[]) {
  const ranks = entries.flatMap(entry => entry.video || entry.rank === null ? [] : [entry.rank]);
  if (!ranks.length) return null;
  return {
    count: ranks.length,
    average: ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length,
    topFour: Math.round(ranks.filter(rank => rank <= 4).length * 100 / ranks.length),
    wins: ranks.filter(rank => rank === 1).length,
  };
}
