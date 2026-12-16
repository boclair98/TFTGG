export type Access = 'checking' | 'ready' | 'tft-running' | 'league-running' | 'unknown';

async function probe(fresh:boolean): Promise<Access> {
  if (!window.tftgg) return 'ready';
  try {
    const status = await window.tftgg.getPracticeStatus(fresh);
    if (status.tftClientDetected) return 'tft-running';
    if (status.gameProcessDetected || status.state === 'game_running') return 'league-running';
    return status.state === 'not_detected' || status.state === 'client_running' ? 'ready' : 'unknown';
  } catch {
    return 'unknown';
  }
}

// The guide and its recommendation panel share one monitor. A fresh request
// invalidates earlier reads, so separate focus listeners could lock each other out.
type Listener = (access:Access)=>void;
const listeners=new Set<Listener>();
let monitor:ReturnType<typeof observe>|undefined;
function observe() {
  const report=(access:Access)=>listeners.forEach(listener=>listener(access));
  let version = 0;
  let pending:Promise<Access>|undefined;
  let retryFresh=false;
  function check(fresh=false):Promise<Access> {
    if (pending && !fresh) return pending;
    const request = ++version;
    // Settle the whole read on timeout, including callers waiting to open a deck.
    // A late tasklist result may still populate the main process cache.
    pending = new Promise<Access>(resolve=>{
      const timeout=window.setTimeout(()=>resolve('unknown'),2500);
      void probe(fresh || retryFresh).then(next=>{
        window.clearTimeout(timeout);
        resolve(next);
      });
    }).then(next=>{
      if (request !== version) return 'checking';
      pending=undefined;
      retryFresh=next==='unknown';
      report(next);
      return next;
    });
    return pending;
  }
  const focus = () => {report('checking');void check(true);};
  const interval = window.setInterval(()=>void check(), 5000);
  window.addEventListener('focus', focus);
  function stop() {
    version++;
    window.clearInterval(interval);
    window.removeEventListener('focus', focus);
  }
  return {focus,stop,check};
}

export function readAccess(fresh=false):Promise<Access> {
  return monitor?.check(fresh) ?? Promise.resolve(window.tftgg?'unknown':'ready');
}

export function watchAccess(report:Listener) {
  if (!window.tftgg) { report('ready'); return; }
  listeners.add(report);
  monitor ??= observe();
  monitor.focus();
  return ()=>{
    listeners.delete(report);
    if (!listeners.size) {
      monitor?.stop();
      monitor=undefined;
    }
  };
}
