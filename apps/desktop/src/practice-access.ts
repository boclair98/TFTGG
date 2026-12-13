export type Access = 'checking' | 'ready' | 'tft-running' | 'league-running' | 'unknown';

export async function readAccess(): Promise<Access> {
  if (!window.tftgg) return 'ready';
  try {
    const status = await window.tftgg.getPracticeStatus();
    if (status.tftClientDetected) return 'tft-running';
    if (status.gameProcessDetected || status.state === 'game_running') return 'league-running';
    return status.state === 'not_detected' || status.state === 'client_running' ? 'ready' : 'unknown';
  } catch {
    return 'unknown';
  }
}
