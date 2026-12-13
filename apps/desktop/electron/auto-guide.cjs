'use strict';

// A launch only controls when a fixed guide opens.
function createAutoGuideWatcher({ getStatus, showGuide, delay = 5000 }) {
  let target = null;
  let timer;

  async function check(current) {
    const isCurrent = () => target === current;
    try {
      const status = await getStatus();
      if (!isCurrent()) return;
      if (['unknown', 'disabled', 'unsupported'].includes(status.state)) {
        current.absentChecks = 0;
        return;
      }
      if (!current.initialized) {
        current.initialized = true;
        current.shown = !current.showOnInitialDetection && status.tftClientDetected;
      }
      if (!status.tftClientDetected) {
        current.absentChecks++;
        if (current.absentChecks >= 2) current.shown = false;
      } else if (!current.shown) {
        current.absentChecks = 0;
        await showGuide(current.snapshot, isCurrent);
        current.shown = true;
      } else {
        current.absentChecks = 0;
      }
    } catch {
      // The next check can retry a transient probe or window failure.
    } finally {
      if (isCurrent()) timer = setTimeout(() => void check(current), delay);
    }
  }

  return {
    setTarget(snapshot, { showOnInitialDetection = false } = {}) {
      clearTimeout(timer);
      target = snapshot ? { snapshot, showOnInitialDetection, shown: false, initialized: false, absentChecks: 0 } : null;
      if (target) void check(target);
    },
  };
}

function sanitizePlannerCode(value) {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > 1024 || !/^[A-Za-z0-9][A-Za-z0-9+_=/~:.,-]{3,1023}$/u.test(value)
      || /^TFTGG:/iu.test(value) || /^(?:https?|file):/iu.test(value)) return undefined;
  return value;
}

module.exports = { createAutoGuideWatcher, sanitizePlannerCode };
