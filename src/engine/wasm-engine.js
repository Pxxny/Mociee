// Glue for the Rust engine compiled to WebAssembly (engine-rs/). Static review only; simulation/endgame stay in JS.
// The module exports a plain C ABI (no wasm-bindgen): alloc/dealloc/out_ptr/load_lexicon/begin_game/meta_json/turn_json.
import { DEFAULT_SETTINGS, ENGINE_VERSION } from './constants.js';
import { summarize } from './review.js';

const enc = new TextEncoder(), dec = new TextDecoder();
const tick = () => new Promise(r => setTimeout(r, 0));

export async function instantiateWasm(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`WASM engine not found (${res.status})`);
  const bytes = await res.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const ex = instance.exports;
  for (const k of ['memory', 'alloc', 'dealloc', 'out_ptr', 'load_lexicon', 'begin_game', 'meta_json', 'turn_json']) if (!ex[k]) throw new Error(`WASM export missing: ${k}`);
  return ex;
}

function put(ex, str) {
  const b = enc.encode(str); const p = ex.alloc(b.length);
  new Uint8Array(ex.memory.buffer, p, b.length).set(b); // re-read memory.buffer after alloc: it may have grown
  return [p, b.length];
}
const readOut = (ex, len) => dec.decode(new Uint8Array(ex.memory.buffer, ex.out_ptr(), len));

export function loadLexiconWasm(ex, name, text) {
  const [np, nl] = put(ex, name); const [tp, tl] = put(ex, text);
  const n = ex.load_lexicon(np, nl, tp, tl);
  ex.dealloc(np, nl); ex.dealloc(tp, tl);
  if (n < 0) throw new Error('WASM lexicon failed to load');
  return n;
}

/** Same result shape as review.js analyzeGame (static mode, heuristic leaves). */
export async function analyzeGameWasm(ex, gcgText, { lexName, lexSize, leaveDescription, settings: userSettings = {}, onProgress = () => {}, onStage = () => {}, shouldCancel = () => false } = {}) {
  const settings = { ...DEFAULT_SETTINGS, ...userSettings, thresholds: { ...DEFAULT_SETTINGS.thresholds, ...(userSettings.thresholds || {}) }, evaluationMode: 'static' };
  const th = settings.thresholds;
  const [gp, gl] = put(ex, gcgText);
  const total = ex.begin_game(gp, gl, th.best, th.excellent, th.good, th.inaccuracy, th.mistake, settings.accuracyTau);
  ex.dealloc(gp, gl);
  if (total < 0) throw new Error('WASM lexicon not loaded');
  const meta = JSON.parse(readOut(ex, ex.meta_json()));

  const warnings = [...meta.warnings]; const unsupported = [];
  const pragLex = (meta.lexicon || '').toUpperCase();
  const lexUp = lexName.toUpperCase();
  if (pragLex && !lexUp.startsWith(pragLex.replace(/\d+$/, '')) && pragLex !== lexUp)
    warnings.push(`GCG declares lexicon ${pragLex} but analysis uses ${lexName}; results for words that differ may be wrong.`);
  if (meta.stoppedAt !== null) unsupported.push(`Replay stopped at turn ${meta.stoppedAt + 1}: ${meta.errors.map(e => `line ${e.line}: ${e.message}`).join('; ')}. Later turns cannot be analysed.`);
  else for (const e of meta.errors) warnings.push(`line ${e.line}: ${e.message}`);

  const turns = []; let complete = true;
  for (let i = 0; i < total; i++) {
    if (shouldCancel()) { complete = false; break; }
    const turn = JSON.parse(readOut(ex, ex.turn_json(i)));
    onStage({ idx: i, total, step: 'start', kind: turn.kind, word: turn.word, pos: turn.pos, score: turn.score, rack: turn.rack, player: turn.player, phony: turn.phony });
    if (turn.analysis?.status === 'done') onStage({ idx: i, total, step: 'ranked', count: turn.analysis.legalPlays, best: turn.analysis.best.word, bestScore: turn.analysis.best.score, bestEquity: turn.analysis.best.equity });
    turns.push(turn);
    onProgress({ done: i + 1, total, turn });
    await tick();
  }
  const players = meta.players.slice(); while (players.length && players[players.length - 1] === null) players.pop();
  const result = {
    version: 1, engineVersion: ENGINE_VERSION, engineImpl: 'rust-wasm', createdAt: new Date().toISOString(), complete,
    lexicon: lexName, lexiconSize: lexSize, leaveModel: leaveDescription, leaveSource: 'heuristic', mode: 'static', settings: { ...settings },
    meta: { players, title: meta.title || '', description: meta.description || '', date: meta.date || '', finalScores: meta.finalScores },
    adjustments: meta.adjustments, warnings, unsupported, turns,
  };
  result.summary = summarize(result);
  return result;
}
