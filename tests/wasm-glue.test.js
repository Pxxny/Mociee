// Tests the JS<->WASM glue (pointer passing, result assembly) against a mock of the WASM exports that is
// backed by the real Rust output of the native binary. The compiled .wasm itself cannot be built in every environment.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { analyzeGameWasm, loadLexiconWasm } from '../src/engine/wasm-engine.js';
import { analyzeGame } from '../src/engine/review.js';
import { LeaveModel } from '../src/engine/leave.js';
import { fullLexicon } from './helpers.js';

const BIN = new URL('../engine-rs/target/release/scrabble-rs', import.meta.url).pathname;
const LEX = new URL('../data/CSW24.txt', import.meta.url).pathname;

function mockExports(gcg, rustOut) {
  const memory = new WebAssembly.Memory({ initial: 100 }); let bump = 2 << 20; const OUT = 1 << 20;
  const dec = new TextDecoder(), enc = new TextEncoder(); const seen = {};
  const write = (str) => { const b = enc.encode(str); new Uint8Array(memory.buffer, OUT, b.length).set(b); return b.length; };
  return { seen, memory,
    alloc: (n) => { const p = bump; bump += n + 8; return p; }, dealloc: () => {}, out_ptr: () => OUT,
    load_lexicon: (np, nl, tp, tl) => { seen.lexName = dec.decode(new Uint8Array(memory.buffer, np, nl)); seen.lexLen = tl; return 280886; },
    begin_game: (p, l, ...th) => { seen.gcgOk = dec.decode(new Uint8Array(memory.buffer, p, l)) === gcg; seen.th = th; return rustOut.turns.length; },
    meta_json: () => write(JSON.stringify(rustOut.meta)), turn_json: (i) => write(JSON.stringify(rustOut.turns[i])) };
}

test('wasm glue: result equals the JS engine result and passes memory/args correctly', { skip: !fs.existsSync(BIN) && 'engine-rs binary not built' }, async () => {
  const f = new URL('../samples/selfplay-sample.gcg', import.meta.url).pathname; const gcg = fs.readFileSync(f, 'utf8');
  const rustOut = JSON.parse(execFileSync(BIN, [LEX, f], { maxBuffer: 1 << 28 }).toString());
  const ex = mockExports(gcg, rustOut);
  assert.equal(loadLexiconWasm(ex, 'CSW24', 'AA\nAB\n'), 280886); assert.equal(ex.seen.lexName, 'CSW24'); assert.equal(ex.seen.lexLen, 6);
  const stages = []; let progress = 0;
  const r = await analyzeGameWasm(ex, gcg, { lexName: 'CSW24', lexSize: 280886, leaveDescription: new LeaveModel().description, onStage: s => stages.push(s.step), onProgress: () => progress++ });
  assert.ok(ex.seen.gcgOk, 'GCG text must arrive intact in WASM memory'); assert.deepEqual(ex.seen.th, [0.05, 2, 5, 12, 25, 45]);
  const js = JSON.parse(JSON.stringify(await analyzeGame(gcg, fullLexicon())));
  const mine = JSON.parse(JSON.stringify(r));
  for (const k of ['createdAt', 'engineImpl']) { delete js[k]; delete mine[k]; }
  js.lexiconSize = mine.lexiconSize = 0;
  assert.deepEqual(mine.turns, js.turns); assert.deepEqual(mine.summary, js.summary); assert.deepEqual(mine.meta, js.meta);
  assert.deepEqual(mine.warnings, js.warnings); assert.deepEqual(mine.unsupported, js.unsupported);
  assert.equal(r.engineImpl, 'rust-wasm'); assert.equal(progress, js.turns.length); assert.ok(stages.includes('start'));
});
test('wasm glue: cancellation returns an incomplete result', { skip: !fs.existsSync(BIN) && 'engine-rs binary not built' }, async () => {
  const f = new URL('../samples/selfplay-sample.gcg', import.meta.url).pathname; const gcg = fs.readFileSync(f, 'utf8');
  const ex = mockExports(gcg, JSON.parse(execFileSync(BIN, [LEX, f], { maxBuffer: 1 << 28 }).toString()));
  let n = 0; const r = await analyzeGameWasm(ex, gcg, { lexName: 'CSW24', lexSize: 1, leaveDescription: 'x', shouldCancel: () => ++n > 3 });
  assert.equal(r.complete, false); assert.equal(r.turns.length, 3);
});
