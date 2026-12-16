'use strict';

const DEFAULT_API_BASE_URL = 'http://127.0.0.1:8080';
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const IDENTIFIER = '[A-Za-z0-9_-]{1,128}';
const RECORD = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));

class BridgePolicyError extends Error {
  constructor(message = '허용되지 않거나 올바르지 않은 앱 요청입니다.') {
    super(message);
    this.name = 'BridgePolicyError';
  }
}

function isLoopbackHostname(hostname) {
  return hostname === 'localhost' || hostname === '[::1]'
    || /^127(?:\.\d{1,3}){3}$/u.test(hostname);
}

function validateApiBaseUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020\u007f]/u.test(value)) {
    throw new BridgePolicyError('API 주소를 올바른 HTTPS 주소 또는 로컬 개발 주소로 입력해 주세요.');
  }
  let url;
  try { url = new URL(value); } catch { throw new BridgePolicyError('API 주소 형식이 올바르지 않습니다.'); }
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHostname(url.hostname)))
      || url.username || url.password || url.search || url.hash || url.pathname !== '/' || !url.hostname) {
    throw new BridgePolicyError('원격 API는 HTTPS만, HTTP는 이 컴퓨터의 로컬 주소만 사용할 수 있습니다.');
  }
  return url.origin;
}

function validateJson(value, depth = 0, budget = { remaining: 20_000 }) {
  budget.remaining -= 1;
  if (budget.remaining < 0 || depth > 16) throw new BridgePolicyError();
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (typeof value === 'string' && value.length <= 32_768) return;
  if (Array.isArray(value)) {
    for (const child of value) validateJson(child, depth + 1, budget);
    return;
  }
  if (RECORD(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new BridgePolicyError();
      validateJson(child, depth + 1, budget);
    }
    return;
  }
  throw new BridgePolicyError();
}

function validateQuery(searchParams, allowed) {
  const seen = new Set();
  for (const [key, value] of searchParams) {
    if (!allowed.includes(key) || seen.has(key)) throw new BridgePolicyError();
    seen.add(key);
    if (key === 'page' && (!/^\d{1,7}$/u.test(value) || Number(value) > 1_000_000)) throw new BridgePolicyError();
    if (key === 'size' && (!/^\d{1,3}$/u.test(value) || Number(value) < 1 || Number(value) > 100)) throw new BridgePolicyError();
    if (key === 'minSamples' && (!/^\d{1,19}$/u.test(value) || BigInt(value) < 1n || BigInt(value) > 9223372036854775807n)) throw new BridgePolicyError();
    if (key === 'sort' && !['sample', 'placement', 'top4'].includes(value)) throw new BridgePolicyError();
    if ((key === 'search' || key === 'unit') && (value.length > 512 || /[\u0000-\u001f\u007f]/u.test(value))) {
      throw new BridgePolicyError();
    }
  }
}

function validateApiRequest(request) {
  if (!RECORD(request) || Object.keys(request).some((key) => !['method', 'path', 'body', 'expectedApiBaseUrl'].includes(key))) {
    throw new BridgePolicyError();
  }
  const { method, path, body } = request;
  const expectedApiBaseUrl = request.expectedApiBaseUrl === undefined ? undefined : validateApiBaseUrl(request.expectedApiBaseUrl);
  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method) || typeof path !== 'string'
      || path.length > 4096 || !path.startsWith('/') || path.startsWith('//')
      || /[\\#\u0000-\u0020\u007f]/u.test(path) || /%|\.\./u.test(path.split('?')[0])) {
    throw new BridgePolicyError();
  }
  const url = new URL(path, 'https://bridge.invalid');
  const pathname = url.pathname;
  let authenticated = false;
  let query = [];
  let allowed = false;
  if (method === 'GET' && ['/api/health', '/api/v1/catalog'].includes(pathname)) allowed = true;
  else if (method === 'GET' && /^\/api\/v1\/catalog\/[A-Za-z0-9_.-]{1,160}$/u.test(pathname)) allowed = true;
  else if (method === 'GET' && pathname === '/api/v1/compositions') {
    allowed = true;
    query = ['page', 'size', 'search', 'unit', 'sort', 'minSamples'];
  } else if (method === 'GET' && new RegExp(`^/api/v1/compositions/${IDENTIFIER}/insights$`, 'u').test(pathname)) {
    allowed = true;
  } else if (method === 'GET' && new RegExp(`^/api/v1/(?:compositions|shared-decks)/${IDENTIFIER}$`, 'u').test(pathname)) {
    allowed = true;
  } else if (pathname === '/api/v1/decks' && ['GET', 'POST'].includes(method)) {
    allowed = true;
    authenticated = true;
    if (method === 'GET') query = ['page', 'size', 'search'];
  } else if (new RegExp(`^/api/v1/decks/${IDENTIFIER}$`, 'u').test(pathname) && ['GET', 'PUT', 'DELETE'].includes(method)) {
    allowed = true;
    authenticated = true;
  } else if (new RegExp(`^/api/v1/decks/${IDENTIFIER}/share$`, 'u').test(pathname) && method === 'POST') {
    allowed = true;
    authenticated = true;
  } else if (new RegExp(`^/api/v1/decks/${IDENTIFIER}/shares$`, 'u').test(pathname) && method === 'DELETE') {
    allowed = true;
    authenticated = true;
  }
  if (!allowed) throw new BridgePolicyError();
  validateQuery(url.searchParams, query);
  if (body !== undefined) {
    if (!['POST', 'PUT'].includes(method) || !RECORD(body)) throw new BridgePolicyError();
    validateJson(body);
    if (Buffer.byteLength(JSON.stringify(body), 'utf8') > MAX_BODY_BYTES) throw new BridgePolicyError('요청 내용이 너무 큽니다.');
  } else if ((method === 'POST' && pathname === '/api/v1/decks') || method === 'PUT') {
    throw new BridgePolicyError();
  }
  return { method, path: pathname + url.search, body, authenticated, ...(expectedApiBaseUrl ? { expectedApiBaseUrl } : {}) };
}

function boundedString(value, maximum, { nonempty = false } = {}) {
  if (typeof value !== 'string' || value.length > maximum || (nonempty && !value.trim())
      || /[\u0000\u000b\u000c]/u.test(value)) throw new BridgePolicyError();
  return value;
}

function sanitizeGuideDeck(input) {
  if (!RECORD(input)) throw new BridgePolicyError();
  validateJson(input);
  if (Buffer.byteLength(JSON.stringify(input), 'utf8') > MAX_BODY_BYTES
      || !Array.isArray(input.units) || input.units.length > 128) throw new BridgePolicyError();
  const instances = new Set();
  const cells = new Set();
  const deck = {
    name: boundedString(input.name, 120),
    notes: boundedString(input.notes, 10_000),
    releaseId: boundedString(input.releaseId, 160, { nonempty: true }),
    units: input.units.map((unit) => {
      if (!RECORD(unit) || !Number.isInteger(unit.starLevel) || unit.starLevel < 1 || unit.starLevel > 4
          || (unit.cell !== null && (!Number.isInteger(unit.cell) || unit.cell < 0 || unit.cell > 27))
          || !Array.isArray(unit.itemIds) || unit.itemIds.length > 16) throw new BridgePolicyError();
      const instanceId = boundedString(unit.instanceId, 160, { nonempty: true });
      if (instances.has(instanceId) || (unit.cell !== null && cells.has(unit.cell))) throw new BridgePolicyError();
      instances.add(instanceId);
      if (unit.cell !== null) cells.add(unit.cell);
      return {
        instanceId,
        characterId: boundedString(unit.characterId, 160, { nonempty: true }),
        starLevel: unit.starLevel,
        itemIds: unit.itemIds.map((id) => boundedString(id, 160, { nonempty: true })),
        cell: unit.cell,
      };
    }),
  };
  return deck;
}

function validateCopyText(value) {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > MAX_BODY_BYTES || value.includes('\u0000')) {
    throw new BridgePolicyError('복사할 내용이 올바르지 않거나 너무 큽니다.');
  }
  return value;
}

function starterQuery(input) {
  if ([2,5,7].includes(input)) return `level=${input}`;
  if (input === 'match') return 'level=2&match=1';
  if (RECORD(input)) {
    const keys = Object.keys(input);
    if (keys.length === 1 && keys.includes('matchStage') && [0,1,2].includes(input.matchStage)) {
      return `level=2&match=1&preview=${input.matchStage}`;
    }
    const hasRound = keys.includes('round');
    if (keys.length === (hasRound ? 3 : 2) && keys.includes('build') && keys.includes('level') &&
        (!hasRound || (typeof input.round === 'string' && /^(?:1-[1-4]|[2-8]-[1-7])$/.test(input.round))) &&
        typeof input.build === 'string' && /^[a-f0-9]{64}$/.test(input.build) &&
        Number.isInteger(input.level) && input.level >= 1 && input.level <= 10) {
      return `level=${input.level}&build=${input.build}${hasRound ? `&round=${input.round}` : ''}`;
    }
  }
  throw new BridgePolicyError();
}

function validateGuideDisplay(input, role) {
  // The original IPC payload was just the opacity or null.
  const request = RECORD(input) ? input : { opacity: input };
  if (role !== 'guide' || Object.keys(request).some(key => !['opacity', 'alwaysOnTop'].includes(key))
      || !Object.hasOwn(request, 'opacity') || ![100, 90, 80, null].includes(request.opacity)
      || (request.alwaysOnTop !== undefined && typeof request.alwaysOnTop !== 'boolean')) throw new BridgePolicyError();
  return { opacity: request.opacity, alwaysOnTop: request.alwaysOnTop };
}

function validateDraftScope(input, currentApiBaseUrl, withDeck = false) {
  const keys = withDeck ? ['apiBaseUrl', 'deck'] : ['apiBaseUrl'];
  if (!RECORD(input) || Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) throw new BridgePolicyError();
  const base = validateApiBaseUrl(input.apiBaseUrl);
  if (base !== currentApiBaseUrl) throw new BridgePolicyError('서버가 바뀌어 이전 초안 요청을 적용하지 않았어요.');
  return base;
}

function isTrustedIpcEvent(event, record) {
  if (!record || record.window.isDestroyed() || event.sender !== record.window.webContents
      || !event.senderFrame || event.senderFrame !== event.sender.mainFrame) return false;
  return event.senderFrame.origin === record.origin;
}

module.exports = {
  DEFAULT_API_BASE_URL, BridgePolicyError, isLoopbackHostname, validateApiBaseUrl,
  validateApiRequest, sanitizeGuideDeck, validateCopyText, validateGuideDisplay, isTrustedIpcEvent, validateDraftScope, starterQuery,
};
