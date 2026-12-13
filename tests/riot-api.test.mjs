import test from 'node:test';
import assert from 'node:assert/strict';
import { RiotApiClient, RiotApiError } from '../src/integrations/riot-api.mjs';

const TEST_CREDENTIAL = 'test-only-credential-0000';
const match = { metadata: { match_id: 'KR_123' }, info: { participants: [] } };
const jsonResponse = (value, headers = {}) => new Response(JSON.stringify(value), {
  status: 200,
  headers: { 'Content-Type': 'application/json', ...headers },
});
const createClient = (overrides = {}) => new RiotApiClient({
  apiKey: TEST_CREDENTIAL,
  minIntervalMs: 0,
  fetchImpl: async () => jsonResponse(match),
  ...overrides,
});

function safeError(code, status = null) {
  return (error) => {
    assert.ok(error instanceof RiotApiError);
    assert.equal(error.code, code);
    assert.equal(error.status, status);
    const printable = `${error.stack}\n${JSON.stringify(error)}`;
    assert.ok(!printable.includes(TEST_CREDENTIAL));
    assert.ok(!printable.includes('secret-upstream-body'));
    assert.ok(!printable.includes('https://'));
    assert.equal(error.cause, undefined);
    return true;
  };
}

test('fixed HTTPS hosts, header-only credentials, GET, redirect rejection, and timeout signal', async () => {
  const calls = [];
  const client = createClient({ fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/challenger')) return jsonResponse({ entries: [] });
    if (url.includes('/by-riot-id/')) return jsonResponse({ puuid: 'test-puuid' });
    if (url.includes('/ids?')) return jsonResponse(['KR_123']);
    return jsonResponse(match);
  } });
  await client.getChallengerLeague();
  await client.getAccountByRiotId('플레이어 /?&', 'KR#1');
  await client.getMatchIds('test-puuid', { start: 2, count: 7 });
  await client.getMatch('KR_123');
  assert.equal(client.requestCount, 4);
  assert.equal(calls[0].url, 'https://kr.api.riotgames.com/tft/league/v1/challenger?queue=RANKED_TFT');
  assert.equal(calls[1].url, `https://asia.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent('플레이어 /?&')}/${encodeURIComponent('KR#1')}`);
  assert.equal(calls[2].url, 'https://asia.api.riotgames.com/tft/match/v1/matches/by-puuid/test-puuid/ids?start=2&count=7');
  assert.equal(calls[3].url, 'https://asia.api.riotgames.com/tft/match/v1/matches/KR_123');
  for (const { url, options } of calls) {
    assert.ok(!url.includes(TEST_CREDENTIAL));
    assert.equal(options.headers['X-Riot-Token'], TEST_CREDENTIAL);
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.signal.aborted, false);
    assert.equal(options.body, undefined);
  }
  assert.ok(!JSON.stringify(client).includes(TEST_CREDENTIAL));
});

test('rejects missing credentials, hostile hosts, unsupported routes, and mismatched regions', () => {
  const invalidConfigs = [
    { apiKey: undefined }, { apiKey: '' }, { apiKey: 'x\r\nX-Other: unsafe' },
    { platform: 'kr.evil.example' }, { platform: 'https://kr.api.riotgames.com' },
    { platform: '__proto__' }, { platform: 'constructor' },
    { routing: 'asia@evil.example' }, { routing: 'kr' },
    { platform: 'kr', routing: 'americas' }, { platform: 'oc1', routing: 'asia' },
    { maxRequests: -1 }, { maxRequests: 1.5 }, { minIntervalMs: -1 },
  ];
  for (const options of invalidConfigs) assert.throws(() => createClient(options), safeError('CONFIG'));
});

test('TFT SEA routing is separate from the three supported account-v1 clusters', async () => {
  const urls = [];
  const client = createClient({ platform: 'sg2', routing: 'sea', fetchImpl: async (url) => {
    urls.push(url);
    return jsonResponse(url.includes('/by-riot-id/') ? { puuid: 'test-puuid' } : match);
  } });
  await client.getMatch('SG2_123');
  await client.getAccountByRiotId('player', 'tag');
  assert.equal(new URL(urls[0]).hostname, 'sea.api.riotgames.com');
  assert.equal(new URL(urls[1]).hostname, 'asia.api.riotgames.com');
});

test('user identifiers remain path data and cannot change host or add a query', async () => {
  let requested;
  const client = createClient({ fetchImpl: async (url) => { requested = url; return jsonResponse(match); } });
  await client.getMatch('https://evil.example/a?api_key=bad#fragment');
  const url = new URL(requested);
  assert.equal(url.hostname, 'asia.api.riotgames.com');
  assert.equal(url.search, '');
  assert.equal(url.hash, '');
  assert.ok(url.pathname.includes('https%3A%2F%2Fevil.example%2Fa%3Fapi_key%3Dbad%23fragment'));
  for (const invalid of ['', ' ', '..', '.', '\r\n', '\ud800']) {
    await assert.rejects(client.getMatch(invalid), safeError('CONFIG'));
  }
});

test('pagination is bounded and invalid inputs consume no request budget', async () => {
  const client = createClient();
  for (const options of [null, [], { start: -1 }, { count: 0 }, { count: 101 }, { count: 1.5 }]) {
    await assert.rejects(client.getMatchIds('test-puuid', options), safeError('CONFIG'));
  }
  assert.equal(client.requestCount, 0);
});

for (const [status, code] of [[401, 'HTTP_ERROR'], [403, 'HTTP_ERROR'], [404, 'HTTP_ERROR'], [503, 'HTTP_ERROR']]) {
  test(`HTTP ${status} errors are safe and never parse raw response bodies`, async () => {
    let bodyRead = false;
    const client = createClient({ fetchImpl: async () => ({
      status,
      headers: new Headers(),
      json() { bodyRead = true; throw new Error(`secret-upstream-body ${TEST_CREDENTIAL}`); },
    }) });
    await assert.rejects(client.getMatch('KR_123'), safeError(code, status));
    assert.equal(bodyRead, false);
    assert.equal(client.requestCount, 1);
  });
}

test('429 without a rate-limit-type still honors Retry-After and blocks queued requests', async () => {
  let now = 10_000;
  let calls = 0;
  const sleeps = [];
  const client = createClient({ nowFn: () => now, sleepFn: async (ms) => { sleeps.push(ms); }, fetchImpl: async () => {
    calls += 1;
    return new Response(`secret-upstream-body ${TEST_CREDENTIAL}`, { status: 429, headers: { 'Retry-After': '120' } });
  } });
  await assert.rejects(client.getMatch('KR_123'), (error) => {
    safeError('RATE_LIMIT', 429)(error);
    assert.equal(error.retryAfterSeconds, 120);
    return true;
  });
  assert.equal(client.blockedUntilEpochMs, 130_000);
  now += 1_500;
  await assert.rejects(client.getMatch('KR_124'), (error) => {
    safeError('RATE_LIMIT')(error);
    assert.equal(error.retryAfterSeconds, 119);
    return true;
  });
  assert.equal(calls, 1);
  assert.equal(client.requestCount, 1);
  assert.deepEqual(sleeps, []);
});

test('429 missing or invalid Retry-After uses a conservative 60-second stop', async () => {
  for (const retry of [undefined, 'invalid']) {
    const client = createClient({ nowFn: () => 1_000, fetchImpl: async () => new Response('', {
      status: 429,
      headers: retry === undefined ? {} : { 'Retry-After': retry },
    }) });
    await assert.rejects(client.getChallengerLeague(), (error) => {
      safeError('RATE_LIMIT', 429)(error);
      assert.equal(error.retryAfterSeconds, 60);
      return true;
    });
    assert.equal(client.blockedUntilEpochMs, 61_000);
  }
});

test('HTTP-date Retry-After is honored and requests can resume after the recorded expiry', async () => {
  let now = Date.parse('2026-12-09T00:00:00Z');
  let calls = 0;
  const client = createClient({ nowFn: () => now, fetchImpl: async () => {
    calls += 1;
    return calls === 1
      ? new Response('', { status: 429, headers: { 'Retry-After': 'Wed, 09 Dec 2026 00:00:30 GMT' } })
      : jsonResponse(match);
  } });
  await assert.rejects(client.getMatch('KR_123'), (error) => error.retryAfterSeconds === 30);
  now += 30_000;
  assert.deepEqual(await client.getMatch('KR_123'), match);
  assert.equal(calls, 2);
});

for (const kind of ['App', 'Method']) {
  test(`${kind} rate-limit/count threshold stops the next call without a long sleep`, async () => {
    let calls = 0;
    const client = createClient({ nowFn: () => 2_000, sleepFn: async () => assert.fail('must not sleep through rate limits'), fetchImpl: async () => {
      calls += 1;
      return jsonResponse(match, {
        [`X-${kind}-Rate-Limit`]: '20:1,100:120',
        [`X-${kind}-Rate-Limit-Count`]: '1:1,100:120',
      });
    } });
    assert.deepEqual(await client.getMatch('KR_123'), match);
    assert.equal(client.blockedUntilEpochMs, 122_000);
    await assert.rejects(client.getMatch('KR_124'), (error) => {
      safeError('RATE_LIMIT')(error);
      assert.equal(error.retryAfterSeconds, 120);
      return true;
    });
    assert.equal(calls, 1);
  });
}

test('multiple limits choose the longest safe deferral and do not shorten a Retry-After', async () => {
  const client = createClient({ nowFn: () => 0, fetchImpl: async () => new Response('', {
    status: 429,
    headers: {
      'Retry-After': '5',
      'X-App-Rate-Limit': '1:10,2:120',
      'X-App-Rate-Limit-Count': '1:10,2:120',
      'X-Method-Rate-Limit': '1:60',
      'X-Method-Rate-Limit-Count': '1:60',
    },
  }) });
  await assert.rejects(client.getMatch('KR_123'), (error) => error.retryAfterSeconds === 120);
  assert.equal(client.blockedUntilEpochMs, 120_000);
});

test('request budget counts failed network attempts and never automatically retries', async () => {
  let calls = 0;
  const client = createClient({ maxRequests: 1, fetchImpl: async () => {
    calls += 1;
    throw new Error(`secret-upstream-body https://example.invalid ${TEST_CREDENTIAL}`);
  } });
  await assert.rejects(client.getMatch('KR_123'), safeError('NETWORK'));
  await assert.rejects(client.getMatch('KR_124'), safeError('REQUEST_BUDGET'));
  assert.equal(calls, 1);
  assert.equal(client.requestCount, 1);
});

test('a zero request budget makes no network request', async () => {
  const client = createClient({ maxRequests: 0, fetchImpl: async () => assert.fail('budget must prevent fetch') });
  await assert.rejects(client.getMatch('KR_123'), safeError('REQUEST_BUDGET'));
  assert.equal(client.requestCount, 0);
});

test('concurrent callers serialize through response parsing and respect minimum start intervals', async () => {
  let now = 0;
  let active = 0;
  let maxActive = 0;
  let releaseFirstBody;
  const firstBody = new Promise((resolve) => { releaseFirstBody = resolve; });
  const starts = [];
  const waits = [];
  const client = createClient({
    minIntervalMs: 1_500,
    nowFn: () => now,
    sleepFn: async (ms) => { waits.push(ms); now += ms; },
    fetchImpl: async () => {
      const index = starts.length;
      starts.push(now);
      active += 1;
      maxActive = Math.max(maxActive, active);
      return {
        status: 200,
        headers: new Headers(),
        async json() {
          if (index === 0) await firstBody;
          now += 100;
          active -= 1;
          return match;
        },
      };
    },
  });
  const operations = [client.getMatch('KR_123'), client.getMatch('KR_124'), client.getMatch('KR_125')];
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(starts.length, 1);
  releaseFirstBody();
  await Promise.all(operations);
  assert.equal(maxActive, 1);
  assert.deepEqual(starts, [0, 1_500, 3_000]);
  assert.deepEqual(waits, [1_400, 1_400]);
});

test('invalid JSON, malformed payloads, and timeouts use safe stable error codes', async () => {
  const badJson = createClient({ fetchImpl: async () => new Response(`secret-upstream-body ${TEST_CREDENTIAL}`) });
  await assert.rejects(badJson.getMatch('KR_123'), safeError('INVALID_JSON', 200));
  for (const value of [null, 'text', [], {}, { metadata: {}, info: null }]) {
    const client = createClient({ fetchImpl: async () => jsonResponse(value) });
    await assert.rejects(client.getMatch('KR_123'), safeError('INVALID_JSON', 200));
  }
  const badIds = createClient({ fetchImpl: async () => jsonResponse(['KR_123', null]) });
  await assert.rejects(badIds.getMatchIds('test-puuid'), safeError('INVALID_JSON', 200));
  const timedOut = createClient({ fetchImpl: async () => {
    throw Object.assign(new Error(`secret-upstream-body ${TEST_CREDENTIAL}`), { name: 'TimeoutError' });
  } });
  await assert.rejects(timedOut.getMatch('KR_123'), safeError('NETWORK'));
});
