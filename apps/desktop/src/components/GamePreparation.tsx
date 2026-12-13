import { useEffect, useId, useState } from 'react';
import type { DeckInput, DesktopBridge } from '../types';
import { validateDeck } from '../model';
import { Icon } from './Icon';
import { Modal } from './Modal';
import './game-preparation.css';

type Scope = { apiBaseUrl: string };
type PinnedGuide = {
  name: string;
  unitCount: number;
  releaseId: string;
  plannerCodeAttached: boolean;
  savedAt: string;
  persisted: boolean;
};
type GuideBridge = DesktopBridge & {
  getPinnedGuide(input: Scope): Promise<PinnedGuide | null>;
  pinGuide(input: Scope & { deck: DeckInput; plannerCode: string | null }): Promise<PinnedGuide>;
  clearPinnedGuide(input: Scope): Promise<void>;
  openPinnedGuide(input: Scope): Promise<void>;
  getGuidePlannerCode(): Promise<string | null>;
};

function guideBridge() {
  const bridge = window.tftgg as GuideBridge | undefined;
  return typeof bridge?.getPinnedGuide === 'function' ? bridge : undefined;
}

export function GamePreparation({ deck }: { deck: DeckInput }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="button game-preparation-trigger" onClick={() => setOpen(true)}>
      <Icon name="board" size={16} />게임 준비
    </button>
    {open && <GamePreparationDialog deck={deck} onClose={() => setOpen(false)} />}
  </>;
}

function GamePreparationDialog({ deck, onClose }: { deck: DeckInput; onClose: () => void }) {
  const bridge = guideBridge();
  const [settings, setSettings] = useState<Awaited<ReturnType<DesktopBridge['getSettings']>> | null>(null);
  const [pinned, setPinned] = useState<PinnedGuide | null>(null);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(Boolean(bridge));
  const [readError, setReadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const codeId = useId();
  const hasDeck = Boolean(deck.name.trim() && deck.releaseId && deck.units.length);

  useEffect(() => {
    if (!bridge) return;
    let active = true;
    let readScope: Scope | null = null;
    async function load() {
      try {
        const current = await bridge!.getSettings();
        if (!active) return;
        setSettings(current);
        readScope = { apiBaseUrl: current.apiBaseUrl };
        const value = await bridge!.getPinnedGuide(readScope);
        if (active) setPinned(value);
      } catch {
        if (active) {
          setReadError(Boolean(readScope));
          setError(readScope ? '지정한 공략을 읽지 못했어요. 저장된 공략은 보관 중이에요.' : '설정을 읽지 못했어요. 게임 준비를 다시 열어 주세요.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [bridge]);

  async function perform(action: (client: GuideBridge, scope: Scope) => Promise<void>, failure: string) {
    if (!bridge || !settings || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action(bridge, { apiBaseUrl: settings.apiBaseUrl });
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  function pin() {
    const plannerCode = code.trim();
    if (plannerCode && (!/^[A-Za-z0-9][A-Za-z0-9+_=/~:.,-]{3,1023}$/.test(plannerCode) || /^(?:TFTGG|https?|file):/i.test(plannerCode))) {
      setError('팀 플래너에서 복사한 한 줄 코드를 입력해 주세요.');
      return;
    }
    void perform(async (client, scope) => {
      const snapshot = await client.pinGuide({ ...scope, deck: validateDeck(deck), plannerCode: plannerCode || null });
      setPinned(snapshot);
      setConfirmClear(false);
      setNotice(snapshot.persisted ? '시작 공략으로 지정했어요.' : '앱을 닫기 전까지 시작 공략으로 지정했어요.');
    }, '공략을 지정하지 못했어요. 다시 시도해 주세요.');
  }

  function toggleDetection(enabled: boolean) {
    void perform(async (client) => {
      await client.setSettings({ clientDetectionEnabled: enabled });
      setSettings(current => current ? { ...current, clientDetectionEnabled: enabled } : current);
    }, '실행 확인 설정을 저장하지 못했어요.');
  }

  function clear() {
    if (!confirmClear) { setConfirmClear(true); return; }
    void perform(async (client, scope) => {
      await client.clearPinnedGuide(scope);
      setPinned(null);
      setCode('');
      setReadError(false);
      setConfirmClear(false);
      setNotice('시작 공략 지정을 해제했어요.');
    }, '지정을 해제하지 못했어요. 다시 시도해 주세요.');
  }

  return <Modal title="게임 준비" onClose={busy ? () => {} : onClose}>
    <div className="game-preparation">
      {!bridge ? <p className="prepare-callout"><Icon name="info" size={17} />Windows 앱에서 시작 공략을 지정할 수 있어요.</p> : <>
        <dl className="prepare-summary">
          <div><dt>편집 중인 덱</dt><dd>{deck.name.trim() || '이름 없는 덱'}<span>{deck.units.length}개 기물</span></dd></div>
          <div><dt>시작 공략</dt><dd>{loading ? '확인 중…' : readError ? '읽기 실패' : pinned?.name || '기본 공략'}
            {pinned && <span>{pinned.unitCount}개 기물{pinned.plannerCodeAttached ? ' · 코드 보관됨' : ''}</span>}</dd></div>
        </dl>
        <label className="prepare-toggle">
          <input type="checkbox" checked={Boolean(settings?.clientDetectionEnabled)} disabled={!settings || busy || loading}
            onChange={event => toggleDetection(event.currentTarget.checked)} />
          <span><b>TFT 실행 시 공략 자동 열기</b><small>TFT가 시작되면 위 공략이 열려요.</small></span>
        </label>
        <div className="prepare-code">
          <label htmlFor={codeId}>팀 플래너 코드 <span className="muted">(선택)</span></label>
          <input id={codeId} value={code} onChange={event => setCode(event.target.value)} maxLength={1024} disabled={busy}
            placeholder="팀 플래너에서 복사한 코드" aria-describedby={`${codeId}-hint`} spellCheck={false} autoComplete="off" />
          <p id={`${codeId}-hint`}>공략 창에서 복사할 수 있어요. 코드 호환과 덱 일치는 TFT 팀 플래너에서 확인하세요.</p>
        </div>
        {!hasDeck && <p className="prepare-callout"><Icon name="info" size={17} />덱 이름과 기물을 먼저 정해 주세요.</p>}
        {pinned?.plannerCodeAttached && !code.trim() && hasDeck && <p className="prepare-hint">코드 칸을 비우고 다시 지정하면 이전 코드를 지워요.</p>}
        {pinned && !pinned.persisted && <p className="prepare-hint">이 공략은 앱이 열려 있을 때만 유지돼요.</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
        {notice && <p className="prepare-confirmation" role="status"><Icon name="check" size={16} />{notice}</p>}
        {confirmClear && <p className="prepare-hint" role="status">이 기기에 보관한 공략과 팀 코드를 지웁니다.</p>}
        <div className="prepare-actions">
          {(pinned || readError) && <button className={`button ${confirmClear ? 'danger-text' : 'ghost'}`} disabled={busy}
            onClick={clear}>{confirmClear ? '삭제하고 지정 해제' : '지정 해제'}</button>}
          {pinned && <button className="button" disabled={busy} onClick={() => void perform(async (client, scope) => {
            await client.openPinnedGuide(scope);
            onClose();
          }, '공략 창을 열지 못했어요. 다시 시도해 주세요.')}><Icon name="external" size={16} />지정한 공략 열기</button>}
          <button className="button primary" disabled={!hasDeck || busy || loading || readError || !settings} onClick={pin}>
            <Icon name="check" size={16} />{pinned ? '현재 덱으로 다시 지정' : '시작 공략으로 지정'}
          </button>
        </div>
      </>}
    </div>
  </Modal>;
}

export function PlannerCodeInGuide() {
  const bridge = guideBridge();
  const [code, setCode] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!bridge) return;
    let active = true;
    bridge.getGuidePlannerCode().then(value => { if (active) setCode(value); }).catch(() => { if (active) setMessage('팀 플래너 코드를 불러오지 못했어요.'); });
    return () => { active = false; };
  }, [bridge]);

  if (!code && !message) return null;
  return <section className="guide-planner-code" aria-label="팀 플래너 코드">
    <div><h2>팀 플래너 코드</h2><p>TFT 팀 플래너에 붙여넣으세요.</p></div>
    {code && <button className="button" onClick={() => {
      void bridge?.copyText(code).then(() => setMessage('코드를 복사했어요.')).catch(() => setMessage('코드를 복사하지 못했어요.'));
    }}><Icon name="copy" size={16} />코드 복사</button>}
    {message && <p className="prepare-hint" role="status">{message}</p>}
  </section>;
}
