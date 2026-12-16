import { useEffect, useState } from 'react';
import { errorMessage } from '../api';
import type { ClientStatus } from '../types';

const labels: Record<ClientStatus['state'], string> = {
  disabled: 'TFT 실행 확인 꺼짐',
  unsupported: 'Windows 앱에서 실행 확인 가능',
  not_detected: 'TFT 실행 대기 중',
  client_running: 'TFT 실행 대기 중',
  game_running: 'TFT 실행 대기 중',
  tft_client_running: 'TFT 클라이언트 실행 중',
  unknown: 'TFT 실행 확인 실패',
};

export function ClientPresence() {
  const [enabled, setEnabled] = useState(false); const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<ClientStatus | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    if (!window.tftgg) { setReady(true); return; }
    window.tftgg.getSettings().then(value => { if (active) { setEnabled(Boolean(value.clientDetectionEnabled)); setReady(true); } }).catch(error => { if (active) setError(errorMessage(error)); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!enabled || !window.tftgg) { setStatus(null); return; }
    let active = true; let pending = false;
    async function refresh() {
      if (pending || !window.tftgg) return; pending = true;
      try { const value = await window.tftgg.getClientStatus(); if (active) { setStatus(value); setError(''); } }
      catch (error) { if (active) setError(errorMessage(error)); } finally { pending = false; }
    }
    void refresh(); const timer = setInterval(() => void refresh(), 15_000);
    return () => { active = false; clearInterval(timer); };
  }, [enabled]);
  async function toggle() {
    if (!window.tftgg || busy) return; setBusy(true); setError('');
    try { await window.tftgg.setSettings({ clientDetectionEnabled: !enabled }); setEnabled(value => !value); }
    catch (error) { setError(errorMessage(error)); } finally { setBusy(false); }
  }
  return <section className="panel settings-panel">
    <h2>TFT 실행 확인</h2>
    <label className="switch-label">
      <input type="checkbox" checked={enabled} disabled={!window.tftgg || !ready || busy} onChange={() => void toggle()} />
      <span>시작 공략 자동 열기</span>
    </label>
    <p className="muted">{window.tftgg ? 'TFT를 켜면 시작 공략이 열려요. 직접 지정한 공략이 없으면 기본 공략을 보여 줘요.' : 'Windows 앱에서 사용할 수 있어요.'}</p>
    {window.tftgg && <p className="muted">자동 열기와 별개로, 주 창에서는 편집·연습·복기를 제한하기 위해 이 PC의 TFT와 리그 게임 실행 여부를 확인해요.</p>}
    {enabled && <div className="client-presence-status" role="status"><b>{status ? labels[status.state] : 'TFT 실행 확인 중…'}</b></div>}
    {error && <p className="field-error" role="alert">{error}</p>}
  </section>;
}
