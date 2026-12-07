// Runs the real compiled src/wasm/scrabble_engine.wasm (skipped when it has not been built) and compares it with the JS engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyzeGameWasm, loadLexiconWasm } from '../src/engine/wasm-engine.js';
import { analyzeGame } from '../src/engine/review.js';
import { LeaveModel } from '../src/engine/leave.js';
import { fullLexicon } from './helpers.js';

const W = new URL('../src/wasm/scrabble_engine.wasm', import.meta.url).pathname;
const LEX = new URL('../data/CSW24.txt', import.meta.url).pathname;
test('real WASM binary == JS engine', { skip: !fs.existsSync(W) && 'no .wasm built' }, async () => {
  const { instance } = await WebAssembly.instantiate(fs.readFileSync(W), {});
  loadLexiconWasm(instance.exports, 'CSW24', fs.readFileSync(LEX, 'utf8'));
  for (const f of ['selfplay-sample.gcg', 'selfplay-sample-2.gcg', 'spec-example.gcg']) {
    const gcg = fs.readFileSync(new URL('../samples/' + f, import.meta.url), 'utf8');
    const r = JSON.parse(JSON.stringify(await analyzeGameWasm(instance.exports, gcg, { lexName: 'CSW24', lexSize: 0, leaveDescription: new LeaveModel().description })));
    const j = JSON.parse(JSON.stringify(await analyzeGame(gcg, fullLexicon())));
    assert.deepEqual(r.turns, j.turns, f); assert.deepEqual(r.summary, j.summary, f); assert.deepEqual(r.warnings, j.warnings, f);
  }
});
