'use strict';
const { TFT, createInventory } = require('./ow-input.mjs');

// Only the OW Electron review target provides packages. Never forward a GEP event to a renderer.
function createReviewSession(packages) {
  let status = packages ? 'waiting' : 'unavailable';
  let inventory = createInventory(), result = null, generation = 0, phase = 'idle';
  let bound = null;
  function clear(next) {
    ++generation;
    inventory = createInventory();
    result = null;
    phase = 'idle';
    status = next;
  }
  function failed() {
    bound = null;
    clear('error');
  }
  function attach(gep) {
    if (!gep || bound === gep) return;
    bound = gep;
    clear('waiting');
    function listen(channel, handle) {
      gep.on(channel, (event, id, data) => {
        if (bound !== gep || id !== TFT) return;
        try { handle(event, data); } catch { clear('error'); }
      });
    }
    listen('error', () => clear('error'));
    listen('elevated-privileges-required', () => clear('error'));
    listen('game-detected', event => {
      clear('locked');
      phase = 'detected';
      const current = generation;
      event.enable();
      Promise.resolve(gep.setRequiredFeatures(TFT, ['summoner_info', 'match_info', 'board', 'bench']))
        .catch(() => { if (current === generation) clear('error'); });
    });
    listen('new-game-event', (_, data) => {
      if (phase === 'idle' || data?.feature !== 'match_info' || (data.gameId != null && data.gameId !== TFT)) return;
      if (data.key === 'match_start') {
        inventory.reset();
        result = null;
        phase = 'running';
      } else if (data.key === 'match_end' && phase === 'running') {
        result = inventory.snapshot();
        inventory = createInventory();
        phase = 'ended';
      }
    });
    listen('new-info-update', (_, data) => {
      if (phase === 'running' || (phase === 'detected' && data?.feature === 'summoner_info')) inventory.accept(data);
    });
    listen('game-exit', () => {
      if (phase === 'idle') return;
      if (phase !== 'ended' || !result?.board.length) return clear('empty');
      phase = 'idle';
      status = 'ready';
      ++generation;
    });
  }
  if (packages) {
    packages.on('ready', (_, name) => { if (name === 'gep') attach(packages.gep); });
    for (const channel of ['failed-to-initialize', 'crashed']) {
      packages.on(channel, (_, name) => { if (!name || name === 'gep') failed(); });
    }
  }
  return {
    async read(monitor) {
      if (status !== 'ready') return { status };
      const current = generation;
      const client = await monitor.get(true);
      if (current !== generation || status !== 'ready' || client.gameProcessDetected || client.tftClientDetected
        || !['not_detected', 'client_running'].includes(client.state)) return {status:'locked'};
      return {status, snapshot:structuredClone(result)};
    }
  };
}
module.exports = {createReviewSession};
