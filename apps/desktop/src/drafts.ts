import { getApiBaseUrl, validateApiBaseUrl } from './api';
import { deckInput, validateDraftDeck } from './model';
import type { DeckInput, DraftSnapshot } from './types';

let operations: Promise<unknown> = Promise.resolve();
function serial<T>(operation: () => Promise<T>): Promise<T> {
  const result = operations.then(operation); operations = result.catch(() => undefined); return result;
}
async function currentOrigin(apiBaseUrl: string) {
  if (validateApiBaseUrl(await getApiBaseUrl()) !== apiBaseUrl) throw new Error('서버 주소가 변경되어 이전 초안 작업을 중단했어요. 현재 입력은 유지됩니다.');
}
const key = (origin: string) => `tftgg.draft:${origin}`;
export function getLocalDraft(apiBaseUrl: string): Promise<DraftSnapshot | null> {
  return serial(async () => {
    await currentOrigin(apiBaseUrl);
    if (window.tftgg) return window.tftgg.getDraft({ apiBaseUrl });
    const raw = localStorage.getItem(key(apiBaseUrl)); if (!raw) return null;
    try {
      const value = JSON.parse(raw);
      if (typeof value.savedAt !== 'string' || !Number.isFinite(new Date(value.savedAt).getTime())) throw new Error();
      return { deck: validateDraftDeck(value.deck), savedAt: value.savedAt, persisted: true };
    } catch { throw new Error('이 기기의 초안을 읽지 못했습니다. 원본을 덮어쓰지 않아요. 초안을 직접 버린 뒤 다시 보관할 수 있습니다.'); }
  });
}
export function saveLocalDraft(apiBaseUrl: string, deck: DeckInput): Promise<{ savedAt: string; persisted: boolean }> {
  const snapshot = deckInput(validateDraftDeck(deck));
  return serial(async () => {
    await currentOrigin(apiBaseUrl);
    if (window.tftgg) return window.tftgg.saveDraft({ apiBaseUrl, deck: snapshot });
    const savedAt = new Date().toISOString();
    localStorage.setItem(key(apiBaseUrl), JSON.stringify({ deck: snapshot, savedAt }));
    return { savedAt, persisted: true };
  });
}
export function clearLocalDraft(apiBaseUrl: string): Promise<void> {
  return serial(async () => {
    await currentOrigin(apiBaseUrl);
    if (window.tftgg) return window.tftgg.clearDraft({ apiBaseUrl });
    localStorage.removeItem(key(apiBaseUrl));
  });
}
