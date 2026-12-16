import { useEffect, useRef, useState } from 'react';
import { errorMessage, getApiBaseUrl, validateApiBaseUrl } from './api';
import { clearLocalDraft, getLocalDraft, saveLocalDraft } from './drafts';
import { deckInput, deckSignature, validateDraftDeck } from './model';
import type { DeckInput, DraftSnapshot } from './types';

export function useDraftPersistence(deck: DeckInput, dirty: boolean, readonly: boolean, connectionVersion: number) {
  const [origin, setOrigin] = useState(''); const [recovery, setRecovery] = useState<DraftSnapshot | null>(null);
  const [blocked, setBlocked] = useState(false); const [checked, setChecked] = useState(false);
  const [error, setError] = useState(''); const [status, setStatus] = useState('');
  const [scopeVersion, setScopeVersion] = useState(0); const scope = useRef(''); const generation = useRef(0);
  const currentOrigin = useRef(origin); currentOrigin.current = origin;
  const currentDeck = useRef(deck); currentDeck.current = deck;
  const signature = deckSignature(deck);
  useEffect(() => {
    const id = ++generation.current; let active = true;
    setOrigin(''); setRecovery(null); setChecked(false); setBlocked(false); setError(''); setStatus('');
    (async () => {
      try {
        const base = validateApiBaseUrl(await getApiBaseUrl());
        if (!active) return; setOrigin(base); currentOrigin.current = base; if (!scope.current) scope.current = base;
        const snapshot = await getLocalDraft(base);
        if (!active || id !== generation.current) return;
        if (snapshot) {
          validateDraftDeck(snapshot.deck);
          if (!Number.isFinite(new Date(snapshot.savedAt).getTime())) throw new Error('초안의 보관 시각을 확인하지 못했습니다. 원본은 덮어쓰지 않아요.');
        }
        setRecovery(snapshot); setChecked(true);
      } catch (error) { if (active && id === generation.current) { setError(errorMessage(error)); setBlocked(true); setChecked(true); } }
    })();
    return () => { active = false; };
  }, [connectionVersion]);
  useEffect(() => {
    if (!origin || !checked || blocked || recovery || readonly || !dirty || !deck.releaseId || scope.current !== origin) return;
    let active = true; const id = generation.current; const snapshot = deckInput(deck);
    setStatus('초안 보관 대기…');
    const timer = setTimeout(() => {
      saveLocalDraft(origin, snapshot).then(result => {
        if (active && id === generation.current && deckSignature(currentDeck.current) === signature) setStatus(result.persisted ? '이 기기에 초안을 보관했어요.' : '초안은 앱을 닫을 때까지 메모리에 유지됩니다.');
      }).catch(error => { if (active && id === generation.current) { setError(errorMessage(error)); setBlocked(true); setStatus(''); } });
    }, 600);
    return () => { active = false; clearTimeout(timer); };
  }, [origin, checked, blocked, recovery, readonly, dirty, signature, scopeVersion]);
  function adoptOrigin() { scope.current = currentOrigin.current; setScopeVersion(value => value + 1); }
  function recovered() { setRecovery(null); adoptOrigin(); setStatus('초안을 새 미저장 덱으로 복구했어요.'); }
  async function discard() {
    // A confirmation belongs to the origin that opened it, even after a game lock.
    const base = origin;
    if (!base || base !== currentOrigin.current) throw new Error('서버 주소가 바뀌어 초안을 지우지 않았어요.');
    const id = generation.current; await clearLocalDraft(base);
    if (id !== generation.current || base !== currentOrigin.current) return;
    setRecovery(null); setError(''); setBlocked(false); setChecked(true); setStatus('이 기기의 초안을 지웠어요.');
  }
  async function saved(base: string) {
    const id = generation.current;
    try { await clearLocalDraft(base); }
    catch (error) { if (id === generation.current) { setError(errorMessage(error)); setBlocked(true); } throw error; }
    if (id === generation.current && base === currentOrigin.current) { setRecovery(null); setBlocked(false); setError(''); setStatus('서버 저장에 성공해 기기 초안을 지웠어요.'); }
  }
  return { origin, recovery, blocked, error, status, adoptOrigin, recovered, discard, saved,
    scopeMismatch: Boolean(origin && scope.current && scope.current !== origin) };
}
