import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyzeGame } from '../src/engine/review.js';
import { playGame } from '../scripts/make-sample-game.js';
import { fullLexicon } from './helpers.js';

const lex = fullLexicon();
const game = playGame({ lex, seed: 3 }).gcg;

test('static review of a full game: every turn analysed, losses >=0, best move is never beaten', async () => {
  const res = await analyzeGame(game, lex);
  assert.equal(res.complete, true); assert.equal(res.unsupported.length, 0);
  assert.equal(res.mode, 'static'); assert.match(res.leaveModel, /heuristic/i);
  for (const t of res.turns) {
    const a = t.analysis; assert.equal(a.status, 'done', t.idx);
    assert.ok(a.loss >= 0 && a.accuracy > 0 && a.accuracy <= 100);
    assert.ok(a.best.equity >= a.actual.equity - 0.051, `turn ${t.idx}`);
    assert.equal(a.winPct, null); // static mode never fabricates a win probability
    assert.ok(a.top.length >= 1 && a.top.every(m => m.scoreCheck !== false));
    if (a.classification === 'Best') assert.ok(a.loss <= 0.05);
  }
  const f = res.summary.final;
  assert.ok(f[0].accuracy >= f[1].accuracy, 'the engine-strong player should score a higher accuracy than the random one');
  assert.equal(res.summary.final[0].moves + res.summary.final[1].moves, res.turns.length);
});
test('player 1 who always plays the engine top move gets only Best moves', async () => {
  const g = playGame({ lex, seed: 5, skill: [0, 0] }).gcg;
  const res = await analyzeGame(g, lex);
  const bad = res.turns.filter(t => t.analysis.classification !== 'Best');
  assert.equal(bad.length, 0, bad.map(t => `${t.idx}:${t.word}`).join(','));
});
test('exchange with unknown tiles and missing racks are reported as not analysable', async () => {
  const res = await analyzeGame('#player1 p1 A\n#player2 p2 B\n>p1: AEINRST 8D RETAINS +66 66\n>p2: -3 +0 0\n>p1: 9C ABC +1 67\n', lex);
  assert.equal(res.turns[1].analysis.status, 'skipped');
});
test('replay failure stops analysis and tells the user which part is unavailable', async () => {
  const res = await analyzeGame('#player1 p1 A\n#player2 p2 B\n>p1: AEINRST 8D RETAINS +66 66\n>p2: AEINRST 1A RETAINS +1 1\n', lex);
  assert.ok(res.unsupported.length === 1 && /Replay stopped at turn 2/.test(res.unsupported[0]));
  assert.equal(res.turns.length, 1);
});
test('cancellation yields a partial, flagged-incomplete result', async () => {
  let n = 0;
  const res = await analyzeGame(game, lex, { shouldCancel: () => ++n > 4 });
  assert.equal(res.complete, false); assert.ok(res.turns.length < 10);
});
test('simulation mode: win% present, deterministic with the same seed, ply-limited', async () => {
  const g = playGame({ lex, seed: 11 }).gcg.split('\n').slice(0, 12).join('\n') + '\n';
  const s = { evaluationMode: 'simulation', topCandidates: 4, simulationCount: 12, seed: 99 };
  const a = await analyzeGame(g, lex, { settings: s }), b = await analyzeGame(g, lex, { settings: s });
  const t = a.turns[2].analysis;
  assert.equal(t.method, 'simulation'); assert.ok(typeof t.winPct === 'number' && t.winPct >= 0 && t.winPct <= 100);
  assert.deepEqual(a.turns.map(x => x.analysis.actual.simEquity), b.turns.map(x => x.analysis.actual.simEquity));
  assert.ok(t.actual.simN > 0);
  for (const x of a.turns) assert.equal(x.analysis.winPct, x.analysis.actual.winPct, 'headline win% must equal the played move win% (0-100 scale)');
});
test('endgame solver is used when the bag is empty (simulation mode)', async () => {
  const full = playGame({ lex, seed: 3 }).gcg.split('\n');
  const res = await analyzeGame(full.join('\n'), lex, { settings: { evaluationMode: 'simulation', topCandidates: 4, simulationCount: 6, endgameDepth: 3 } });
  const eg = res.turns.filter(t => t.analysis.method === 'endgame');
  assert.ok(eg.length > 0, 'expected at least one endgame turn');
  assert.ok(eg.every(t => typeof t.analysis.actual.endgameValue === 'number'));
});
test('sample GCG files in samples/ analyse without replay errors', async () => {
  for (const f of fs.readdirSync(new URL('../samples/', import.meta.url)).filter(x => x.endsWith('.gcg'))) {
    const res = await analyzeGame(fs.readFileSync(new URL(`../samples/${f}`, import.meta.url), 'utf8'), lex);
    assert.equal(res.unsupported.length, 0, f);
  }
});
