// Adapter between the UI and the analysis engine (Web Worker). Swap this file's implementation
// to talk to another engine (e.g. a Macondo/MAGPIE HTTP wrapper) - the UI only uses this interface.
let worker = null, seq = 0; const pending = new Map();
let status = { state: 'idle', lexicon: null, size: 0, leave: 'Heuristic leave values (no self-play trained leave table installed)', leaveSource: 'heuristic', ms: 0 };
const listeners = new Set();
export const onStatus = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const setStatus = (s) => { status = { ...status, ...s }; listeners.forEach(f => f(status)); };
export const getStatus = () => status;

function ensure() {
  if (worker) return worker;
  worker = new Worker(new URL('../worker/analysis.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const m = e.data, p = pending.get(m.id);
    if (m.type === 'progress') { p && p.onProgress && p.onProgress(m); return; }
    if (!p) return;
    pending.delete(m.id);
    if (m.type === 'error') p.reject(new Error(m.message)); else p.resolve(m);
  };
  worker.onerror = (e) => { setStatus({ state: 'error', error: e.message }); pending.forEach(p => p.reject(new Error(e.message))); pending.clear(); };
  return worker;
}
function call(msg, onProgress) {
  const id = ++seq;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject, onProgress }); ensure().postMessage({ ...msg, id }); });
}

export async function checkLexicons(names = ['CSW24', 'CSW21', 'NWL23']) {
  const out = {};
  for (const n of names) {
    try { const r = await fetch(new URL(`data/${n}.txt`, document.baseURI), { method: 'HEAD' }); out[n] = r.ok; } catch { out[n] = false; }
  }
  return out;
}
export async function loadLexicon(name, leaveTable = null) {
  setStatus({ state: 'loading', lexicon: name });
  try {
    const r = await call({ type: 'init', name, url: new URL(`data/${name}.txt`, document.baseURI).href, leaveTable });
    setStatus({ state: 'ready', lexicon: r.name, size: r.size, ms: r.ms, leave: r.leave, leaveSource: r.leaveSource, error: null });
    return r;
  } catch (e) { setStatus({ state: 'error', error: e.message }); throw e; }
}
export function analyze(gcg, settings, onProgress) { return call({ type: 'analyze', gcg, settings }, onProgress).then(m => m.result); }
export function cancel() { worker && worker.postMessage({ type: 'cancel' }); }
export function lookup(word) { return call({ type: 'lookup', word }); }
