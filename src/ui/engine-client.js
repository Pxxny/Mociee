// Adapter between the UI and the analysis engine (Web Worker). Swap this file's implementation
// to talk to another engine (e.g. a Macondo/MAGPIE HTTP wrapper) - the UI only uses this interface.
let worker = null, seq = 0; const pending = new Map();
let status = { state: 'idle', lexicon: null, size: 0, leave: 'Heuristic leave values (no self-play trained leave table installed)', leaveSource: 'heuristic', ms: 0 };
const listeners = new Set();
export const onStatus = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const setStatus = (s) => { status = { ...status, ...s }; listeners.forEach(f => f(status)); };
export const getStatus = () => status;

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('../worker/analysis.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const m = e.data, p = pending.get(m.id);
    if (m.type === 'progress' || m.type === 'stage') { p && p.onProgress && p.onProgress(m); return; }
    if (!p) return;
    pending.delete(m.id);
    if (m.type === 'error') p.reject(new Error(m.message)); else p.resolve(m);
  };
  worker.onerror = (e) => { setStatus({ state: 'error', error: e.message }); pending.forEach(p => p.reject(new Error(e.message))); pending.clear(); };
  return worker;
}
function call(msg, onProgress) {
  const id = ++seq;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject, onProgress }); getWorker().postMessage({ ...msg, id }); });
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
    setStatus({ state: 'ready', engine: r.engine, wasmError: r.wasmError, lexicon: r.name, size: r.size, ms: r.ms, leave: r.leave, leaveSource: r.leaveSource, error: null });
    return r;
  } catch (e) { setStatus({ state: 'error', error: e.message }); throw e; }
}
export function analyze(gcg, settings, onProgress) { return call({ type: 'analyze', gcg, settings }, onProgress).then(m => m.result); }
export function cancel() { worker && worker.postMessage({ type: 'cancel' }); }
export function lookup(word) { return call({ type: 'lookup', word }); }

let loadingP = null;
/** Make sure `name` is loaded (idempotent, shares in-flight loads). */
export async function ensure(name, leaveTable = null) {
  if (status.state === 'ready' && status.lexicon === name) return status;
  if (!loadingP) loadingP = loadLexicon(name, leaveTable).finally(() => { loadingP = null; });
  return loadingP;
}
const data = (msg) => call(msg).then(m => m.data);
export const gameNew = (options) => data({ type: 'gnew', options });
export const gamePlay = (placed) => data({ type: 'gplay', placed });
export const gameExchange = (tiles) => data({ type: 'gexchange', tiles });
export const gamePass = () => data({ type: 'gpass' });
export const gameBot = () => data({ type: 'gbot' });
export const gameResign = () => data({ type: 'gresign' });
export const checkWords = (words) => data({ type: 'check', words });
export const position = (rows, rack, top = 10) => data({ type: 'position', rows, rack, top });
