'use strict';

const { validateApiRequest, validateApiBaseUrl } = require('./bridge-policy.cjs');
const { validToken, WorkspaceCredentialError } = require('./storage.cjs');
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const failure = (status, code, message) => ({ ok: false, status, data: { code, message } });

async function readJson(response) {
  if (response.status === 204) return null;
  if (Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) throw new Error('RESPONSE_LIMIT');
  let length = 0;
  const chunks = [];
  if (!response.body) throw new Error('INVALID_JSON');
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > MAX_RESPONSE_BYTES) throw new Error('RESPONSE_LIMIT');
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function redactCredential(value, token) {
  if (!token) return value;
  if (typeof value === 'string') return value.replaceAll(token, '[보호된 인증 정보]');
  if (Array.isArray(value)) return value.map((child) => redactCredential(child, token));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, redactCredential(child, token)]));
  }
  return value;
}

class DesktopApiClient {
  #getApiBaseUrl;
  #tokenStore;
  #fetch;
  #tokens = new Map();
  #sessions = new Map();

  constructor({ getApiBaseUrl, tokenStore, fetchImpl = globalThis.fetch }) {
    this.#getApiBaseUrl = getApiBaseUrl;
    this.#tokenStore = tokenStore;
    this.#fetch = fetchImpl;
  }

  async #send(base, method, route, body, token) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    return this.#fetch(base + route, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15_000),
    });
  }

  async #getToken(base) {
    if (this.#tokens.has(base)) return this.#tokens.get(base);
    if (this.#sessions.has(base)) return this.#sessions.get(base);
    const pending = (async () => {
      const stored = await this.#tokenStore.load(base);
      if (validToken(stored)) {
        this.#tokens.set(base, stored);
        return stored;
      }
      const response = await this.#send(base, 'POST', '/api/v1/sessions', {});
      if (!response.ok) {
        try { await response.body?.cancel(); } catch { /* No raw errors or response bodies. */ }
        throw new Error('SESSION_UNAVAILABLE');
      }
      const session = await readJson(response);
      if (!session || !validToken(session.token)) throw new Error('SESSION_UNAVAILABLE');
      this.#tokens.set(base, session.token);
      await this.#tokenStore.save(base, session.token);
      return session.token;
    })();
    this.#sessions.set(base, pending);
    try { return await pending; } finally { this.#sessions.delete(base); }
  }

  async request(input, originOverride) {
    let request;
    let base;
    try {
      request = validateApiRequest(input);
      base = validateApiBaseUrl(originOverride ?? this.#getApiBaseUrl());
    } catch {
      return failure(400, 'INVALID_REQUEST', '허용된 API 경로와 연결 주소를 확인해 주세요.');
    }
    if (request.expectedApiBaseUrl && request.expectedApiBaseUrl !== base) {
      return failure(409, 'WORKSPACE_SCOPE_CHANGED', '서버 주소가 바뀌어 이전 작업공간의 요청을 적용하지 않았어요.');
    }
    let token;
    try {
      if (request.authenticated) token = await this.#getToken(base);
      const response = await this.#send(base, request.method, request.path, request.body, token);
      const data = await readJson(response);
      // A bad token is reported without silently replacing the user's workspace.
      return { ok: response.ok, status: response.status, data: redactCredential(data, token) };
    } catch (error) {
      if (error instanceof WorkspaceCredentialError) return failure(0, 'WORKSPACE_CREDENTIAL_UNAVAILABLE', error.message);
      return failure(0, 'CONNECTION_ERROR', '서버에 연결할 수 없거나 응답이 올바르지 않습니다. 연결 설정을 확인한 뒤 다시 시도해 주세요.');
    }
  }
}

module.exports = { DesktopApiClient, readJson };
