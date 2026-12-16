'use strict';

const { execFile } = require('node:child_process');
const path = require('node:path');
const { promisify } = require('node:util');
const run = promisify(execFile);
const TFT_IMAGES = new Set(['tftclient.exe', 'tftclient-win64-shipping.exe']);
const LEAGUE_GAME_IMAGE = 'League of Legends.exe';
const PRACTICE_IMAGES = new Set([...TFT_IMAGES, LEAGUE_GAME_IMAGE.toLowerCase()]);

async function listRiotImages(includeLeagueGame, runTasklist) {
  const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tasklist.exe');
  const imageFilters = includeLeagueGame ? ['TFTClient*', LEAGUE_GAME_IMAGE] : ['TFTClient*'];
  const allowedImages = includeLeagueGame ? PRACTICE_IMAGES : TFT_IMAGES;
  const outputs = await Promise.all(imageFilters.map(image => runTasklist(
    executable, ['/FI', `IMAGENAME eq ${image}`, '/FO', 'CSV', '/NH'],
    { windowsHide: true, timeout: 15_000, maxBuffer: 16_384 },
  )));
  // Only the exact image name in the first CSV column is relevant. The
  // localized no-results line has no CSV row.
  const names = new Set();
  for (const { stdout } of outputs) {
    for (const line of stdout.split(/\r?\n/u)) {
      const image = /^\s*"([^"\r\n]+)",/u.exec(line)?.[1].toLowerCase();
      if (image && allowedImages.has(image)) names.add(image.slice(0, -4));
    }
  }
  return [...names];
}

function status(state, checkedAt = null, clientDetected = false, gameProcessDetected = false) {
  const messages = {
    disabled: '클라이언트 실행 확인이 꺼져 있어요.',
    unsupported: 'Windows 앱에서 클라이언트 실행 여부를 확인할 수 있어요.',
    not_detected: 'TFT 전용 클라이언트가 감지되지 않았어요.',
    tft_client_running: '이 PC에서 TFT 전용 클라이언트가 실행 중이에요.',
    client_running: '리그 클라이언트 실행 중 · TFT 전용 클라이언트 대기 중',
    game_running: '리그 게임 프로세스 실행 중 · TFT 전용 클라이언트 대기 중',
    unknown: '클라이언트 실행 여부를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.',
  };
  return { state, checkedAt, clientDetected, gameProcessDetected, tftClientDetected: state === 'tft_client_running',
    tftConfirmed: false, liveDataAvailable: false, message: messages[state] };
}

class ClientStatusMonitor {
  #platform; #probe; #clock; #cached = null; #pending = null; #generation = 0;
  constructor({ platform = process.platform, probe, clock = () => Date.now(), includeLeagueGame = false, runTasklist = run } = {}) {
    this.#platform = platform; this.#clock = clock;
    this.#probe = probe || (() => listRiotImages(includeLeagueGame, runTasklist));
  }
  invalidate() { this.#generation++; this.#cached = null; }
  async get(enabled, { fresh = false } = {}) {
    if (!enabled) { this.invalidate(); return status('disabled'); }
    if (this.#platform !== 'win32') return status('unsupported');
    if (fresh) {
      // A probe started before the workspace regained focus cannot grant access.
      // Drain it before starting another tasklist pair, even on rapid refocus.
      this.invalidate();
      const version = this.#generation;
      if (this.#pending) await this.#pending;
      if (version !== this.#generation) return status('disabled');
    }
    if (this.#cached && this.#clock() - this.#cached.at < 4000) return structuredClone(this.#cached.value);
    if (this.#pending) return this.#pending;
    const generation = this.#generation;
    const pending = (async () => {
      const checkedAt = new Date(this.#clock()).toISOString();
      let value;
      try {
        const names = await this.#probe();
        if (!Array.isArray(names) || names.length > 5 || names.some(name => typeof name !== 'string')) throw new Error('INVALID_PROCESS_RESULT');
        const running = new Set(names.map(name => name.toLowerCase()));
        const tft = running.has('tftclient') || running.has('tftclient-win64-shipping');
        const league = running.has('leagueclient') || running.has('leagueclientux');
        const leagueGame = running.has('league of legends');
        const state = tft ? 'tft_client_running' : leagueGame ? 'game_running' : league ? 'client_running' : 'not_detected';
        value = status(state, checkedAt, league, leagueGame);
      } catch { value = status('unknown', checkedAt); }
      if (generation !== this.#generation) return status('disabled');
      this.#cached = { at: this.#clock(), value };
      return structuredClone(value);
    })();
    this.#pending = pending;
    try { return await pending; } finally { if (this.#pending === pending) this.#pending = null; }
  }
}
module.exports = { ClientStatusMonitor };
