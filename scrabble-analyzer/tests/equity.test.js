import test from 'node:test';
import assert from 'node:assert/strict';
import { LeaveModel } from '../src/engine/leave.js';
import { rackFromString, equityOfPlay, bestExchange, rankCandidates, passMove } from '../src/engine/equity.js';
import { generateMoves } from '../src/engine/movegen.js';
import { Board } from '../src/engine/board.js';
import { fullLexicon } from './helpers.js';
import { classify, moveAccuracy } from '../src/engine/review.js';
import { DEFAULT_SETTINGS } from '../src/engine/constants.js';

const L = new LeaveModel();
const lv = s => L.value(rackFromString(s));

test('leave heuristic orders tiles sensibly and is labelled as heuristic', () => {
  assert.ok(lv('?') > lv('S') && lv('S') > lv('E') && lv('E') > lv('') && lv('') > lv('V') && lv('V') > lv('Q'));
  assert.ok(lv('EE') < 2 * lv('E')); // duplicate penalty
  assert.ok(lv('AEIOU') < lv('AERST')); // vowel/consonant balance
  assert.ok(lv('QU') > lv('Q'));
  assert.equal(L.source, 'heuristic'); assert.match(L.description, /heuristic/i);
});
test('trained leave table overrides heuristic when present', () => {
  const m = LeaveModel.withTable({ 'S': 99 }); assert.equal(m.value(rackFromString('S')), 99);
  assert.equal(m.source, 'table');
});
test('equity = score + leave (bag>0)', () => {
  const rack = rackFromString('AEINRST'); const ctx = { leave: L, bag: 40, oppRackValue: 0 };
  const play = generateMoves(new Board(), rack, fullLexicon()).find(m => m.word === 'RETAINS');
  const e = equityOfPlay(play, rack, ctx);
  assert.equal(e.leave, ''); assert.equal(e.equity, 66);
  const half = generateMoves(new Board(), rack, fullLexicon()).find(m => m.word === 'ANT');
  const e2 = equityOfPlay(half, rack, ctx);
  assert.equal(e2.equity, e2.score + lv('EIRS'));
});
test('endgame adjustment: going out wins 2x opponent rack, stuck tiles cost their value', () => {
  const rack = rackFromString('QI'); const ctx = { leave: L, bag: 0, oppRackValue: 5 };
  const out = generateMoves(new Board(), rack, fullLexicon()).find(m => m.word === 'QI');
  assert.equal(equityOfPlay(out, rack, ctx).adj, 10);
  const part = generateMoves(new Board(), rackFromString('QIZ'), fullLexicon()).find(m => m.word === 'ZA' || m.word === 'QI');
  const e = equityOfPlay(part, rackFromString('QIZ'), ctx);
  assert.ok(e.adj < 0);
});
test('exchange requires >=7 tiles in bag and keeps the best leave', () => {
  const rack = rackFromString('QVVUUWW');
  assert.equal(bestExchange(rack, { leave: L, bag: 6, oppRackValue: 0 }), null);
  const ex = bestExchange(rack, { leave: L, bag: 30, oppRackValue: 0 });
  assert.ok(ex.exchanged.length >= 1 && ex.equity === ex.leaveValue);
});
test('ranking includes pass and sorts by equity', () => {
  const rack = rackFromString('AEINRST'); const ctx = { leave: L, bag: 30, oppRackValue: 0 };
  const r = rankCandidates(generateMoves(new Board(), rack, fullLexicon()), rack, ctx);
  for (let i = 1; i < r.length; i++) assert.ok(r[i - 1].equity >= r[i].equity);
  assert.ok(r.some(m => m.type === 'pass'));
});
test('classification thresholds and accuracy curve', () => {
  const th = DEFAULT_SETTINGS.thresholds;
  assert.deepEqual([0, 1, 4, 10, 20, 40].map(x => classify(x, th)), ['Best', 'Excellent', 'Good', 'Inaccuracy', 'Mistake', 'Blunder']);
  assert.equal(moveAccuracy(0, 45), 100);
  assert.ok(moveAccuracy(10, 45) > moveAccuracy(30, 45));
  assert.ok(classify(3, { ...th, good: 2, inaccuracy: 3 }) === 'Inaccuracy'); // thresholds are adjustable
});
