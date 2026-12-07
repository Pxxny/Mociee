import test from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../src/engine/game.js';
import { analyzeGame, analyzePosition } from '../src/engine/review.js';
import { generateMoves, movePlaced } from '../src/engine/movegen.js';
import { rankCandidates, rackFromString } from '../src/engine/equity.js';
import { LeaveModel } from '../src/engine/leave.js';
import { Board } from '../src/engine/board.js';
import { TILE_COUNTS } from '../src/engine/constants.js';
import { fullLexicon } from './helpers.js';

const lex = fullLexicon();
const humanBestMove = (g) => { // stand-in "human": plays the engine's top move through the public human API
  const rack = g.racks[g.h]; const r = rankCandidates(generateMoves(g.board, rack, lex), rack, g.ctx(g.h));
  const m = r[0];
  if (m.type === 'play') return g.humanPlay(movePlaced(m));
  if (m.type === 'exchange') return g.exchange(g.h, m.exchanged);
  return g.pass(g.h);
};
const tileTotal = (g) => g.bag.length + g.size(0) + g.size(1) + g.board.count;

test('new game: 100 tiles conserved, 7-tile racks, human first', () => {
  const g = new GameState({ lex, seed: 1 });
  assert.equal(tileTotal(g), 100); assert.equal(g.size(0), 7); assert.equal(g.size(1), 7); assert.equal(g.bag.length, 86); assert.ok(g.humanTurn());
});
test('human move validation: rejects invalid word, bad geometry, missing tiles; accepts a legal word and scores it by the rules', () => {
  const g = new GameState({ lex, seed: 2 });
  const rack = g.racks[0]; const letters = []; for (let i = 0; i < 26; i++) for (let k = 0; k < rack[i]; k++) letters.push(i + 1);
  const bogus = [{ r: 7, c: 7, ch: 26, blank: false }, { r: 7, c: 8, ch: 26, blank: false }]; // ZZ
  assert.equal(g.humanPlay(bogus).ok, false);
  assert.equal(g.humanPlay([{ r: 7, c: 7, ch: letters[0], blank: false }, { r: 8, c: 8, ch: letters[0], blank: false }]).ok, false);
  const m = rankCandidates(generateMoves(g.board, rack, lex), rack, g.ctx(0)).find(x => x.type === 'play');
  const res = g.humanPlay(movePlaced(m));
  assert.ok(res.ok); assert.equal(res.score, m.score); assert.equal(g.cum[0], m.score); assert.ok(g.botTurn()); assert.equal(g.size(0), 7); assert.equal(tileTotal(g), 100);
  assert.equal(g.humanPlay(movePlaced(m)).ok, false); // not your turn
});
test('all three bot levels only play legal, lexicon-valid moves and keep tile conservation', () => {
  for (const level of ['easy', 'medium', 'strong']) {
    const g = new GameState({ lex, seed: 5, level, humanFirst: false });
    for (let i = 0; i < 6 && !g.over; i++) { assert.ok(g.botTurn()); assert.ok(g.botMove().ok); if (!g.over) humanBestMove(g); assert.equal(tileTotal(g), 100); }
  }
});
test('full game completes; exported GCG replays with matching scores and no replay errors', async () => {
  const g = new GameState({ lex, seed: 9, level: 'strong' });
  let guard = 0;
  while (!g.over && guard++ < 200) { if (g.humanTurn()) humanBestMove(g); else g.botMove(); }
  assert.ok(g.over, 'game must terminate'); assert.ok(g.result.scores.length === 2);
  const res = await analyzeGame(g.gcg(), lex);
  assert.equal(res.unsupported.length, 0); assert.equal(res.complete, true);
  assert.ok(res.turns.every(t => !t.warnings.some(w => /mismatch/i.test(w))), 'engine score must equal GCG score');
  assert.deepEqual(res.meta.finalScores, g.result.scores);
  assert.equal(res.summary.final[0].blunders + res.summary.final[1].blunders, res.turns.filter(t => t.analysis.classification === 'Blunder').length);
});
test('exchange rules and resign', () => {
  const g = new GameState({ lex, seed: 3 });
  assert.equal(g.exchange(0, 'ZZZZ').ok, false);
  const r = g.rackStr(0).slice(0, 2); assert.ok(g.exchange(0, r).ok); assert.equal(g.size(0), 7); assert.equal(tileTotal(g), 100);
  g.resign(0); assert.ok(g.over); assert.equal(g.result.winner, 1);
});
test('analyzePosition: manual board + rack gives ranked static candidates', () => {
  const b = new Board(); const rows = b.toRows(); rows[7] = '.......HI......';
  const r = analyzePosition(rows, 'AEINRST', lex, new LeaveModel());
  assert.ok(r.top.length === 10 && r.top[0].equity >= r.top[1].equity && r.top.every(m => m.scoreCheck !== false));
  assert.equal(r.method, 'static'); assert.throws(() => analyzePosition(rows, '', lex, new LeaveModel()));
});

test('per-letter tile conservation after EVERY turn of full games; bot draws from the same bag', () => {
  for (const [seed, level] of [[21, 'easy'], [22, 'medium'], [23, 'strong']]) {
    const g = new GameState({ lex, seed, level, humanFirst: seed % 2 === 0 });
    let guard = 0;
    while (!g.over && guard++ < 200) {
      const bagBefore = g.bag.length, botBefore = g.size(g.b);
      if (g.humanTurn()) humanBestMove(g); else { const placedBefore = g.board.count; g.botMove(); const drew = g.size(g.b) - (botBefore - (g.board.count - placedBefore)); if (g.board.count > placedBefore) assert.equal(bagBefore - g.bag.length, Math.min(bagBefore, g.board.count - placedBefore), 'bot refill must come out of the bag'); void drew; }
      const all = new Int16Array(27);
      for (const t of g.bag) all[t]++;
      for (let i = 0; i < 27; i++) all[i] += g.racks[0][i] + g.racks[1][i];
      const bc = g.board.tileCounts(); for (let i = 0; i < 27; i++) all[i] += bc[i];
      assert.deepEqual(Array.from(all), Array.from(TILE_COUNTS), `letter counts drifted (seed ${seed})`);
    }
    assert.ok(g.over);
    const un = g.unseenFor(g.h); assert.equal(un.reduce((a, b) => a + b, 0), g.bag.length + g.size(g.b) + 0);
  }
});
