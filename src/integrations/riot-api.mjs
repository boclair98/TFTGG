import { setTimeout as sleep } from 'node:timers/promises';

// The endpoint reference is authoritative for TFT match routing (including SEA).
// https://developer.riotgames.com/api-details/tft-match-v1
export const PLATFORM_ROUTING = Object.freeze({
  br1: 'americas',
  la1: 'americas',
  la2: 'americas',
  na1: 'americas',
  kr: 'asia',
  jp1: 'asia',
  eun1: 'europe',
  euw1: 'europe',
  tr1: 'europe',
  ru: 'europe',
  me1: 'europe',
  oc1: 'sea',
  ph2: 'sea',
  sg2: 'sea',
  th2: 'sea',
  tw2: 'sea',
  vn2: 'sea',
});
const ROUTINGS = new Set(['americas', 'asia', 'europe', 'sea']);
const REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_RETRY_AFTER_SECONDS = 60;

const ERROR_MESSAGES = Object.freeze({
  CONFIG: 'Riot API configuration is missing or invalid. Check the local API key and routing settings.',
  INVALID_INPUT: 'The Riot API request parameters are invalid.',
  REQUEST_BUDGET: 'The configured Riot API request budget has been reached. Save progress before continuing.',
  RATE_LIMIT: 'Riot API requests are paused by a rate limit. Save progress and wait before continuing.',
  UNAUTHORIZED: 'Riot API authentication failed (401). Check the local API key before continuing.',
  FORBIDDEN: 'Riot API access was denied (403). Check key validity and API access before continuing.',
  NOT_FOUND: 'The requested Riot API resource was not found (404).',
  UPSTREAM_UNAVAILABLE: 'Riot API is temporarily unavailable. Progress can be resumed later.',
  HTTP_ERROR: 'Riot API rejected the request with an unexpected HTTP status.',
  NETWORK: 'The Riot API request could not be completed because of a network error.',
  TIMEOUT: 'The Riot API request exceeded the 15-second time limit.',
  INVALID_JSON: 'Riot API returned an invalid JSON response.',
  INVALID_RESPONSE: 'Riot API returned an unexpected response structure.',
});
const PUBLIC_ERROR_CODES = Object.freeze({
  INVALID_INPUT: 'CONFIG',
  UNAUTHORIZED: 'HTTP_ERROR',
  FORBIDDEN: 'HTTP_ERROR',
  NOT_FOUND: 'HTTP_ERROR',
  UPSTREAM_UNAVAILABLE: 'HTTP_ERROR',
  TIMEOUT: 'NETWORK',
  INVALID_RESPONSE: 'INVALID_JSON',
});

/** Safe for CLI output: no upstream body, URL, credential, or nested cause. */
export class RiotApiError extends Error {
  constructor(code, { status = null, retryAfterSeconds = null } = {}) {
    const safeCode = Object.hasOwn(ERROR_MESSAGES, code) ? code : 'HTTP_ERROR';
    super(ERROR_MESSAGES[safeCode]);
    this.name = 'RiotApiError';
    this.code = PUBLIC_ERROR_CODES[safeCode] ?? safeCode;
    this.status = Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
    this.retryAfterSeconds = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
      ? Math.ceil(retryAfterSeconds)
      : null;
  }
}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNonemptyString = (value) => typeof value === 'string' && value.trim().length > 0;

function pathSegment(value) {
  if (!isNonemptyString(value) || value.length > 512 || /[\u0000-\u001f\u007f]/u.test(value)
      || value === '.' || value === '..') {
    throw new RiotApiError('INVALID_INPUT');
  }
  try {
    // Also escapes RFC 3986 punctuation; inputs can never alter the fixed host.
    return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  } catch {
    throw new RiotApiError('INVALID_INPUT');
  }
}

function parseRatePairs(value) {
  const pairs = new Map();
  if (typeof value !== 'string') return pairs;
  for (const entry of value.split(',')) {
    const match = /^(\d+)\s*:\s*(\d+(?:\.\d+)?)$/u.exec(entry.trim());
    if (!match) continue;
    const amount = Number(match[1]);
    const seconds = Number(match[2]);
    if (Number.isSafeInteger(amount) && Number.isFinite(seconds) && seconds > 0
        && seconds * 1_000 <= Number.MAX_SAFE_INTEGER) {
      pairs.set(seconds, amount);
    }
  }
  return pairs;
}

function retryAfterSeconds(value, now) {
  if (typeof value !== 'string' || value.trim() === '') return DEFAULT_RETRY_AFTER_SECONDS;
  const trimmed = value.trim();
  if (/^\d+(?:\.\d+)?$/u.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds * 1_000 <= Number.MAX_SAFE_INTEGER) {
      return Math.max(1, Math.ceil(seconds));
    }
    return DEFAULT_RETRY_AFTER_SECONDS;
  }
  const date = Date.parse(trimmed);
  return Number.isFinite(date)
    ? Math.max(1, Math.ceil((date - now) / 1_000))
    : DEFAULT_RETRY_AFTER_SECONDS;
}

function httpError(status) {
  if (status === 401) return new RiotApiError('UNAUTHORIZED', { status });
  if (status === 403) return new RiotApiError('FORBIDDEN', { status });
  if (status === 404) return new RiotApiError('NOT_FOUND', { status });
  if (status >= 500) return new RiotApiError('UPSTREAM_UNAVAILABLE', { status });
  return new RiotApiError('HTTP_ERROR', { status });
}

async function discardBody(response) {
  // Error payloads are deliberately never read, logged, or attached to errors.
  try {
    await response.body?.cancel();
  } catch {
    // A disconnected/locked error body must not replace the safe HTTP error.
  }
}

/**
 * A small, serial Riot TFT reader. Rate-limit waits are returned to the caller
 * instead of sleeping through a long window, so its checkpoint remains durable.
 * Instances do not coordinate with other processes or consumers of the same key.
 */
export class RiotApiClient {
  #apiKey;
  #platform;
  #routing;
  #fetch;
  #sleep;
  #now;
  #minIntervalMs;
  #maxRequests;
  #requestCount = 0;
  #lastStartedAt = null;
  #blockedUntilEpochMs = 0;
  #queue = Promise.resolve();

  constructor({
    apiKey,
    platform = 'kr',
    routing = 'asia',
    fetchImpl = globalThis.fetch,
    minIntervalMs = 1_500,
    maxRequests = 40,
    sleepFn = sleep,
    nowFn = Date.now,
  } = {}) {
    const platformName = typeof platform === 'string' ? platform.toLowerCase() : '';
    const routingName = typeof routing === 'string' ? routing.toLowerCase() : '';
    if (typeof apiKey !== 'string' || apiKey.length < 1 || apiKey.length > 512
        || !/^[A-Za-z0-9_-]+$/u.test(apiKey)
        || !Object.hasOwn(PLATFORM_ROUTING, platformName)
        || !ROUTINGS.has(routingName) || PLATFORM_ROUTING[platformName] !== routingName
        || typeof fetchImpl !== 'function' || typeof sleepFn !== 'function'
        || typeof nowFn !== 'function'
        || !Number.isSafeInteger(minIntervalMs) || minIntervalMs < 0
        || !Number.isSafeInteger(maxRequests) || maxRequests < 0) {
      throw new RiotApiError('CONFIG');
    }
    this.#apiKey = apiKey;
    this.#platform = platformName;
    this.#routing = routingName;
    this.#fetch = fetchImpl;
    this.#sleep = sleepFn;
    this.#now = nowFn;
    this.#minIntervalMs = minIntervalMs;
    this.#maxRequests = maxRequests;
  }

  get requestCount() {
    return this.#requestCount;
  }

  get blockedUntilEpochMs() {
    return this.#blockedUntilEpochMs;
  }

  async getChallengerLeague() {
    return this.#enqueue(
      this.#platform,
      '/tft/league/v1/challenger?queue=RANKED_TFT',
      // Riot may omit empty lists. The caller normalizes and whitelists fields.
      (value) => isRecord(value) && (value.entries === undefined || Array.isArray(value.entries)),
    );
  }

  async getAccountByRiotId(gameName, tagLine) {
    // account-v1 supports three clusters; SEA accounts are queryable on ASIA.
    // https://developer.riotgames.com/api-details/account-v1
    const accountRouting = this.#routing === 'sea' ? 'asia' : this.#routing;
    return this.#enqueue(
      accountRouting,
      `/riot/account/v1/accounts/by-riot-id/${pathSegment(gameName)}/${pathSegment(tagLine)}`,
      (value) => isRecord(value) && isNonemptyString(value.puuid),
    );
  }

  async getMatchIds(puuid, options = {}) {
    if (!isRecord(options)) throw new RiotApiError('INVALID_INPUT');
    const { start = 0, count = 20 } = options;
    if (!Number.isSafeInteger(start) || start < 0
        || !Number.isSafeInteger(count) || count < 1 || count > 100) {
      throw new RiotApiError('INVALID_INPUT');
    }
    return this.#enqueue(
      this.#routing,
      `/tft/match/v1/matches/by-puuid/${pathSegment(puuid)}/ids?start=${start}&count=${count}`,
      (value) => Array.isArray(value) && value.every(isNonemptyString),
    );
  }

  async getMatch(matchId) {
    return this.#enqueue(
      this.#routing,
      `/tft/match/v1/matches/${pathSegment(matchId)}`,
      (value) => isRecord(value) && isRecord(value.metadata) && isRecord(value.info),
    );
  }

  #time() {
    const now = this.#now();
    if (!Number.isSafeInteger(now) || now < 0) throw new RiotApiError('CONFIG');
    return now;
  }

  #enqueue(hostRouting, path, validate) {
    // Both pieces are constructed internally. No public method accepts a URL.
    const url = `https://${hostRouting}.api.riotgames.com${path}`;
    const result = this.#queue.then(() => this.#perform(url, validate));
    this.#queue = result.then(() => undefined, () => undefined);
    return result;
  }

  #throwIfBlocked(now) {
    if (this.#blockedUntilEpochMs > now) {
      throw new RiotApiError('RATE_LIMIT', {
        retryAfterSeconds: (this.#blockedUntilEpochMs - now) / 1_000,
      });
    }
  }

  #recordRateHeaders(headers, now) {
    for (const kind of ['App', 'Method']) {
      const limits = parseRatePairs(headers.get(`X-${kind}-Rate-Limit`));
      const counts = parseRatePairs(headers.get(`X-${kind}-Rate-Limit-Count`));
      for (const [seconds, limit] of limits) {
        if (limit > 0 && counts.has(seconds) && counts.get(seconds) >= limit) {
          // The exact reset time is unknown; a full window from receipt is safe.
          this.#blockedUntilEpochMs = Math.max(this.#blockedUntilEpochMs, now + Math.ceil(seconds * 1_000));
        }
      }
    }
  }

  async #perform(url, validate) {
    this.#throwIfBlocked(this.#time());
    if (this.#requestCount >= this.#maxRequests) throw new RiotApiError('REQUEST_BUDGET');
    if (this.#lastStartedAt !== null) {
      let waitMs = this.#lastStartedAt + this.#minIntervalMs - this.#time();
      while (waitMs > 0) {
        try {
          await this.#sleep(waitMs);
        } catch {
          throw new RiotApiError('NETWORK');
        }
        waitMs = this.#lastStartedAt + this.#minIntervalMs - this.#time();
      }
    }
    this.#throwIfBlocked(this.#time());
    this.#lastStartedAt = this.#time();
    this.#requestCount += 1;
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    let response;
    try {
      response = await this.#fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json', 'X-Riot-Token': this.#apiKey },
        redirect: 'error',
        signal,
      });
    } catch (error) {
      const timedOut = signal.aborted || error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw new RiotApiError(timedOut ? 'TIMEOUT' : 'NETWORK');
    }
    if (!response || !Number.isInteger(response.status) || response.status < 100
        || response.status > 599 || typeof response.headers?.get !== 'function'
        || typeof response.json !== 'function') {
      throw new RiotApiError('INVALID_RESPONSE');
    }
    const receivedAt = this.#time();
    this.#recordRateHeaders(response.headers, receivedAt);
    if (response.status === 429) {
      const seconds = retryAfterSeconds(response.headers.get('Retry-After'), receivedAt);
      this.#blockedUntilEpochMs = Math.max(this.#blockedUntilEpochMs, receivedAt + seconds * 1_000);
      await discardBody(response);
      throw new RiotApiError('RATE_LIMIT', {
        status: 429,
        retryAfterSeconds: (this.#blockedUntilEpochMs - receivedAt) / 1_000,
      });
    }
    if (response.status !== 200) {
      await discardBody(response);
      throw httpError(response.status);
    }
    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      const timedOut = signal.aborted || error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw new RiotApiError(timedOut ? 'TIMEOUT' : 'INVALID_JSON', { status: 200 });
    }
    if (!validate(payload)) throw new RiotApiError('INVALID_RESPONSE', { status: 200 });
    return payload;
  }
}
