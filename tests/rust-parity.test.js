// Parity: the Rust engine (native build) must produce the same static review as the JS engine.
// Skipped automatically when the binary has not been built:  cd engine-rs && cargo build --release
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { analyzeGame } from '../src/engine/review.js';
import { fullLexicon } from './helpers.js';

const BIN = new URL('../engine-rs/target/release/scrabble-rs', import.meta.url).pathname;
const LEX = new URL('../data/CSW24.txt', import.meta.url).pathname;
const have = fs.existsSync(BIN);

function diff(a, b, path = '', out = []) {
  if (out.length > 8) return out;
  if (typeof a === 'number' && typeof b === 'number') { if (Math.abs(a - b) > 1e-9) out.push(`${path}: js=${a} rust=${b}`); return out; }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') { if (a !== b) out.push(`${path}: js=${JSON.stringify(a)} rust=${JSON.stringify(b)}`); return out; }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push(`${path}: array/object mismatch`); return out; }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) diff(a[k], b[k], `${path}.${k}`, out);
  return out;
}

for (const f of fs.readdirSync(new URL('../samples/', import.meta.url)).filter(x => x.endsWith('.gcg'))) {
  test(`rust == js static review: ${f}`, { skip: !have && 'engine-rs binary not built' }, async () => {
    const path = new URL(`../samples/${f}`, import.meta.url).pathname;
    const rust = JSON.parse(execFileSync(BIN, [LEX, path], { maxBuffer: 1 << 28 }).toString());
    const js = JSON.parse(JSON.stringify(await analyzeGame(fs.readFileSync(path, 'utf8'), fullLexicon())));
    assert.equal(rust.turns.length, js.turns.length);
    assert.deepEqual(rust.meta.finalScores, js.meta.finalScores);
    for (let i = 0; i < js.turns.length; i++) {
      const d = diff(js.turns[i], rust.turns[i], `turn${i}`);
      assert.deepEqual(d, [], `turn ${i + 1} differs`);
    }
  });
}

import os from 'node:os';
import path from 'node:path';
import { playGame } from '../scripts/make-sample-game.js';

const EDGE = {
  'edge-challenge-exchange': `#player1 p1 Alice
#player2 p2 Bob
#lexicon CSW24
>p1: AEINRST 8D RETAINX +66 66
>p1: AEINRST -- -66 0
>p2: AEHINRT 8D RETHINK +30 30
>p1: ABCDEFG -3 +0 0
>p2: (time) -10 20
>p1: QQQQQQQ - +0 0
>p3: AEI 8D XX +1 1
>p1: ABCDEFG 9D GG +1 1
>p2: AEIOUUU L7 U(S)E +5 14
>p1: AEI (EU) +4 40
`,
  'edge-through-blank-phony-word': `#player1 p1 A
#player2 p2 B
>p1: ?EINRST 8D RETAINS +66 66
>p2: ZZZZZZZ 7K ZZ +3 3
>p1: ?ABCDEF F7 A(T) +2 68
>p2: AEILNOR 8D .E +1 4
`,
};
for (const [name, gcg] of Object.entries(EDGE)) {
  test(`rust == js on edge cases: ${name}`, { skip: !have && 'engine-rs binary not built' }, async () => {
    const p = path.join(os.tmpdir(), `${name}.gcg`); fs.writeFileSync(p, gcg);
    const rust = JSON.parse(execFileSync(BIN, [LEX, p], { maxBuffer: 1 << 28 }).toString());
    const js = JSON.parse(JSON.stringify(await analyzeGame(gcg, fullLexicon())));
    assert.equal(rust.turns.length, js.turns.length);
    assert.equal(rust.meta.stoppedAt, js.unsupported.length ? rust.meta.stoppedAt : null);
    for (let i = 0; i < js.turns.length; i++) assert.deepEqual(diff(js.turns[i], rust.turns[i], `turn${i}`), [], `turn ${i + 1}`);
  });
}
for (const seed of [31, 32, 33, 34]) {
  test(`rust == js on generated game seed ${seed}`, { skip: !have && 'engine-rs binary not built' }, async () => {
    const gcg = playGame({ lex: fullLexicon(), seed, skill: [0, seed % 3 * 4] }).gcg;
    const p = path.join(os.tmpdir(), `gen-${seed}.gcg`); fs.writeFileSync(p, gcg);
    const rust = JSON.parse(execFileSync(BIN, [LEX, p], { maxBuffer: 1 << 28 }).toString());
    const js = JSON.parse(JSON.stringify(await analyzeGame(gcg, fullLexicon())));
    for (let i = 0; i < js.turns.length; i++) assert.deepEqual(diff(js.turns[i], rust.turns[i], `turn${i}`), [], `seed ${seed} turn ${i + 1}`);
  });
}
