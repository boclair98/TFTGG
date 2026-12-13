import type { ApiEnvelope, ApiRequest } from './types';

const DEFAULT_API_URL = 'http://127.0.0.1:8080';
const SETTINGS_KEY = 'tftgg.api-base';
let browserSessionPromise: Promise<string> | undefined;
let browserSessionBase = '';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, data: unknown) {
    const payload = data && typeof data === 'object' ? data as Record<string, unknown> : {};
    super(typeof payload.message === 'string' ? payload.message : status === 0
      ? '서버에 연결하지 못했습니다. 연결 주소와 서버 실행 상태를 확인해 주세요.'
      : `요청을 처리하지 못했습니다. (HTTP ${status})`);
    this.name = 'ApiError'; this.status = status;
    this.code = typeof payload.code === 'string' ? payload.code : 'REQUEST_FAILED';
  }
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : '요청을 처리하지 못했습니다. 다시 시도해 주세요.';
}

export async function getApiBaseUrl() {
  if (window.tftgg) return (await window.tftgg.getSettings()).apiBaseUrl;
  return localStorage.getItem(SETTINGS_KEY) || DEFAULT_API_URL;
}

export function validateApiBaseUrl(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('올바른 서버 주소를 입력해 주세요.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
    || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) {
    throw new Error('원격 서버는 HTTPS, 로컬 서버는 HTTP 주소를 사용해 주세요. 주소에 계정·경로·쿼리를 넣을 수 없습니다.');
  }
  return url.origin;
}

export async function setApiBaseUrl(value: string) {
  const apiBaseUrl = validateApiBaseUrl(value.trim());
  if (window.tftgg) await window.tftgg.setSettings({ apiBaseUrl });
  else localStorage.setItem(SETTINGS_KEY, apiBaseUrl);
  browserSessionPromise = undefined; browserSessionBase = '';
}

async function browserFetch<T>(base: string, request: ApiRequest, token?: string): Promise<ApiEnvelope<T>> {
  try {
    const response = await fetch(base + request.path, {
      method: request.method,
      headers: { Accept: 'application/json', ...(request.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: request.body ? JSON.stringify(request.body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data } as ApiEnvelope<T>;
  } catch { throw new ApiError(0, null); }
}

async function workspaceToken(base: string) {
  if (browserSessionBase !== base) { browserSessionBase = base; browserSessionPromise = undefined; }
  const storageKey = `tftgg.workspace:${base}`;
  const saved = localStorage.getItem(storageKey);
  if (saved) return saved;
  if (!browserSessionPromise) {
    const pending = (async () => {
      const response = await browserFetch<{ token: string }>(base, { method: 'POST', path: '/api/v1/sessions', body: {} });
      if (!response.ok) throw new ApiError(response.status, response.data);
      if (typeof response.data?.token !== 'string') throw new ApiError(502, { message: '기기 작업공간 응답을 확인할 수 없습니다.' });
      localStorage.setItem(storageKey, response.data.token);
      return response.data.token;
    })();
    browserSessionPromise = pending;
    pending.catch(() => { if (browserSessionPromise === pending) browserSessionPromise = undefined; });
  }
  return browserSessionPromise;
}

export async function api<T>(method: ApiRequest['method'], path: string, body?: object, expectedApiBaseUrl?: string): Promise<T> {
  const expected = expectedApiBaseUrl ? validateApiBaseUrl(expectedApiBaseUrl) : undefined;
  const request: ApiRequest = { method, path, ...(body ? { body } : {}), ...(expected ? { expectedApiBaseUrl: expected } : {}) };
  let response: ApiEnvelope;
  try {
    if (window.tftgg) response = await window.tftgg.api(request);
    else {
      // A request and its workspace credential share one immutable origin snapshot.
      const base = validateApiBaseUrl(await getApiBaseUrl());
      if (expected && base !== expected) throw new ApiError(409, { code: 'API_ORIGIN_CHANGED', message: '서버 주소가 변경되어 이전 작업을 중단했어요. 현재 서버에서 다시 시도해 주세요.' });
      const token = /^\/api\/v1\/decks(?:\/|\?|$)/.test(path) ? await workspaceToken(base) : undefined;
      response = await browserFetch(base, request, token);
    }
  } catch (error) { if (error instanceof ApiError) throw error; throw new ApiError(0, null); }
  if (!response.ok) throw new ApiError(response.status, response.data);
  return response.data as T;
}

export async function copyText(text: string) {
  if (window.tftgg) await window.tftgg.copyText(text);
  else await navigator.clipboard.writeText(text);
}
