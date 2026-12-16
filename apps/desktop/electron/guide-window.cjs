'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function readState(filename) {
  try {
    const stat = fs.lstatSync(filename);
    if (!stat.isFile() || stat.size > 4096) return {};
    const value = JSON.parse(fs.readFileSync(filename, 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const { displayId, left, top, width, height, alwaysOnTop } = value;
    const state = typeof alwaysOnTop === 'boolean' ? { alwaysOnTop } : {};
    if ([displayId, left, top, width, height].every(Number.isSafeInteger) && width > 0 && height > 0) {
      Object.assign(state, { displayId, left, top, width, height });
    }
    return state;
  } catch { return {}; }
}

// A debounced, small local write must also finish when the last window closes.
function writeState(filename, json) {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, json, { mode: 0o600, flag: 'wx' });
    fs.renameSync(temporary, filename);
    return true;
  } catch {
    try { fs.rmSync(temporary, { force: true }); } catch { /* Keep the in-memory preference. */ }
    return false;
  }
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Work-area offsets are in DIP, so moving a monitor (even left of the primary)
// or moving its taskbar does not strand the guide at an old desktop coordinate.
function fit(area, size, position) {
  const minWidth = Math.min(340, area.width);
  const minHeight = Math.min(480, area.height);
  const width = clamp(size.width ?? 460, minWidth, area.width);
  const height = clamp(size.height ?? 820, minHeight, area.height);
  return {
    x: area.x + clamp(position?.left ?? area.width - width - 24, 0, area.width - width),
    y: area.y + clamp(position?.top ?? 24, 0, area.height - height),
    width, height, minWidth, minHeight,
  };
}

function createGuideWindowState(directory, screen) {
  const filename = path.join(directory, 'guide-window.json');
  let state = readState(filename);
  let lastWritten;

  function options() {
    const display = screen.getAllDisplays().find(candidate => candidate.id === state.displayId);
    const target = display ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    return { ...fit(target.workArea, state, display && state), alwaysOnTop: state.alwaysOnTop ?? true };
  }

  function track(window) {
    let timer;
    function save(adjust = true) {
      if (window.isDestroyed()) return;
      const normal = window.getNormalBounds();
      const { id, workArea } = screen.getDisplayMatching(normal);
      if (workArea.width <= 0 || workArea.height <= 0) return;
      const { minWidth, minHeight, ...bounds } = fit(workArea, normal, {
        left: normal.x - workArea.x, top: normal.y - workArea.y,
      });
      if (adjust && window.isNormal()) {
        const [currentWidth, currentHeight] = window.getMinimumSize();
        if (minWidth !== currentWidth || minHeight !== currentHeight) window.setMinimumSize(minWidth, minHeight);
        if (Object.keys(bounds).some(key => normal[key] !== bounds[key])) window.setBounds(bounds);
      }
      state = {
        displayId: id, left: bounds.x - workArea.x, top: bounds.y - workArea.y,
        width: bounds.width, height: bounds.height, alwaysOnTop: window.isAlwaysOnTop(),
      };
      const json = JSON.stringify(state);
      if (json !== lastWritten && writeState(filename, json)) lastWritten = json;
    }

    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(save, 300);
    }

    const displayEvents = ['display-added', 'display-removed', 'display-metrics-changed'];
    for (const event of displayEvents) screen.on(event, schedule);
    for (const event of ['move', 'resize', 'restore', 'unmaximize', 'leave-full-screen', 'always-on-top-changed']) {
      window.on(event, schedule);
    }
    window.on('close', () => save(false));
    window.once('closed', () => {
      clearTimeout(timer);
      for (const event of displayEvents) screen.off(event, schedule);
    });
  }

  return { options, track };
}

module.exports = { createGuideWindowState };
