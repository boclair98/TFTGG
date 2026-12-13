import { summarizeDecks } from '../src/integrations/opgg-decks.mjs';

const ENDPOINT = 'https://mcp-api.op.gg/mcp';
const CLIENT_APP = 'TFTGG integration probe/0.1.0';
const REQUEST_TIMEOUT_MS = 15_000;

// This diagnostic never accesses the game process, credentials, or player data.
class OpggMcpClient {
  #sessionId;
  #protocolVersion = '2025-06-18';
  #requestId = 0;

  async connect() {
    const result = await this.request('initialize', {
      protocolVersion: this.#protocolVersion,
      capabilities: {},
      clientInfo: { name: 'tftgg-integration-probe', version: '0.1.0' },
    });
    if (!result?.protocolVersion || !result?.capabilities?.tools) {
      throw new Error('OP.GG가 예상한 MCP 도구 기능을 반환하지 않았습니다.');
    }
    this.#protocolVersion = result.protocolVersion;
    await this.request('notifications/initialized', undefined, true);
    return result.serverInfo;
  }

  async request(method, params, notification = false) {
    const id = notification ? undefined : ++this.#requestId;
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(this.#sessionId ? { 'Mcp-Session-Id': this.#sessionId } : {}),
        ...(method !== 'initialize'
          ? { 'MCP-Protocol-Version': this.#protocolVersion }
          : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    this.#sessionId = response.headers.get('mcp-session-id') ?? this.#sessionId;

    if (!response.ok) {
      const retryAfter = response.headers.get('retry-after');
      throw new Error(
        `OP.GG HTTP ${response.status}` +
          (response.status === 429 && retryAfter
            ? ` (Retry-After: ${retryAfter})`
            : ''),
      );
    }
    if (notification || response.status === 204) {
      await response.body?.cancel();
      return;
    }

    let message;
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('text/event-stream')) {
      message = await this.#readEventResponse(response, id);
    } else {
      message = await response.json();
    }
    if (message?.id !== id || message?.jsonrpc !== '2.0') {
      throw new Error('OP.GG MCP 응답의 요청 식별자를 확인할 수 없습니다.');
    }
    if (message.error) {
      throw new Error(`OP.GG MCP 오류 ${message.error.code}: ${message.error.message}`);
    }
    if (!Object.hasOwn(message, 'result')) {
      throw new Error('OP.GG MCP 응답에 result가 없습니다.');
    }
    return message.result;
  }

  async #readEventResponse(response, id) {
    if (!response.body) throw new Error('MCP 이벤트 응답 본문이 없습니다.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    let dataLines = [];

    function consumeLine(line) {
      if (line === '') {
        if (!dataLines.length) return;
        const message = JSON.parse(dataLines.join('\n'));
        dataLines = [];
        if (message?.id === id) return message;
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).replace(/^ /, ''));
      }
    }

    try {
      while (true) {
        const { value, done } = await reader.read();
        pending += decoder.decode(value, { stream: !done });
        let newline;
        while ((newline = pending.indexOf('\n')) !== -1) {
          const line = pending.slice(0, newline).replace(/\r$/, '');
          pending = pending.slice(newline + 1);
          const message = consumeLine(line);
          if (message) return message;
        }
        if (done) {
          if (pending) consumeLine(pending.replace(/\r$/, ''));
          const message = consumeLine('');
          if (message) return message;
          break;
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    throw new Error('MCP 이벤트 스트림에서 요청에 대한 응답을 찾지 못했습니다.');
  }
}

async function main() {
  const flags = process.argv.slice(2);
  if (flags.some((flag) => flag !== '--decks')) {
    throw new Error('사용법: node scripts/check-opgg.mjs [--decks]');
  }

  const client = new OpggMcpClient();
  const server = await client.connect();
  const tools = [];
  let cursor;
  const seenCursors = new Set();
  do {
    const page = await client.request('tools/list', cursor ? { cursor } : {});
    if (!Array.isArray(page?.tools)) throw new Error('MCP 도구 목록 형식이 변경되었습니다.');
    tools.push(...page.tools);
    cursor = page.nextCursor;
    if (cursor) {
      if (seenCursors.has(cursor) || seenCursors.size >= 20) {
        throw new Error('MCP 도구 목록의 페이지 응답이 반복되거나 허용 범위를 초과했습니다.');
      }
      seenCursors.add(cursor);
    }
  } while (cursor);

  const tftTools = tools.filter((tool) => tool.name?.startsWith('tft_'));
  if (!tftTools.length) throw new Error('공개된 TFT 도구를 찾지 못했습니다.');
  console.log(JSON.stringify({
    checkedAt: new Date().toISOString(),
    endpoint: ENDPOINT,
    server,
    tftTools: tftTools.map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputParameters: Object.keys(inputSchema?.properties ?? {}),
    })),
  }, null, 2));

  if (flags.includes('--decks')) {
    if (!tftTools.some((tool) => tool.name === 'tft_list_meta_decks')) {
      throw new Error('tft_list_meta_decks 도구가 더 이상 공개되어 있지 않습니다.');
    }
    const result = await client.request('tools/call', {
      name: 'tft_list_meta_decks',
      arguments: { client_app: CLIENT_APP },
    });
    console.log(JSON.stringify(summarizeDecks(result), null, 2));
  }
}

main().catch((error) => {
  const reason = error.name === 'TimeoutError'
    ? 'OP.GG 요청 시간이 초과되었습니다. 잠시 후 다시 시도하세요.'
    : error.message;
  console.error(`연동 확인 실패: ${reason}`);
  process.exitCode = 1;
});
