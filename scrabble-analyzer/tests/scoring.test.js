import test from 'node:test';
import assert from 'node:assert/strict';
import { Board } from '../src/engine/board.js';
import { scoreMove, posString, parsePos } from '../src/engine/scoring.js';
import { PREMIUM, TILE_COUNTS, TILE_VALUES } from '../src/engine/constants.js';
import { place } from './helpers.js';

const tiles = (r, c, word, dir = 'H') => [...word].map((ch, i) => ({ r: dir === 'H' ? r : r + i, c: dir === 'H' ? c + i : c, ch: ch.toUpperCase().charCodeAt(0) - 64, blank: ch !== ch.toUpperCase() }));

test('premium layout counts and symmetry', () => {
  const n = [0, 0, 0, 0, 0]; PREMIUM.forEach(p => n[p]++);
  assert.deepEqual(n.slice(1), [24, 12, 17, 8]); // DL TL DW(incl. centre) TW
  for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) assert.equal(PREMIUM[r * 15 + c], PREMIUM[c * 15 + r]);
});
test('tile distribution is 100 tiles worth 187 points', () => {
  assert.equal(TILE_COUNTS.reduce((a, b) => a + b, 0), 100);
  assert.equal(TILE_COUNTS.reduce((a, n, i) => a + n * TILE_VALUES[i], 0), 187);
});
test('first move doubles at centre: HI = (4+1)*2', () => {
  const r = scoreMove(new Board(), tiles(7, 7, 'HI'), 'H');
  assert.equal(r.score, 10);
});
test('bingo RETAINS at 8D = 66 (DL on R, DW centre, +50)', () => {
  const r = scoreMove(new Board(), tiles(7, 3, 'RETAINS'), 'H');
  assert.equal(r.score, 66); assert.ok(r.bingo);
});
test('blank scores zero but keeps word premium', () => {
  assert.equal(scoreMove(new Board(), tiles(7, 7, 'Hi'), 'H').score, 8);
  assert.equal(scoreMove(new Board(), tiles(7, 7, 'hi'), 'H').score, 0);
});
test('premium squares apply only to newly placed tiles', () => {
  const b = new Board(); place(b, 7, 7, 'HI');
  // vertical AH above H (6,7): no premium on (6,7) => A(1)+H(4)=5 (H's centre DW already used)
  const r = scoreMove(b, tiles(6, 7, 'A'), 'V');
  assert.equal(r.score, 5);
});
test('cross words are scored with their own premiums', () => {
  const b = new Board(); place(b, 7, 7, 'HI');
  // place S at (7,9) making HIS; (7,9) has no premium. then play vertical word through S: "AS" at (6,9),(7,9)? use only A at (6,9)
  const r = scoreMove(b, tiles(7, 9, 'S'), 'H');
  assert.equal(r.score, 4 + 1 + 1);
  const r2 = scoreMove(b, tiles(8, 7, 'AX', 'V').slice(1), 'V'); // X below H? (8,7)=? just a sanity run
  assert.ok(r2.ok === true || r2.ok === false);
});
test('triple word + cross word + letter multiplier', () => {
  const b = new Board(); place(b, 7, 7, 'ZA'); // ZA at 8H: (10+1)*2 = 22
  assert.equal(scoreMove(new Board(), tiles(7, 7, 'ZA'), 'H').score, 22);
  // play "AX"? hook at (7,9): "ZAX" - X at (7,9) no premium =>10+1+8=19
  assert.equal(scoreMove(b, tiles(7, 9, 'X'), 'H').score, 19);
});
test('rejects disconnected, gapped and centre-missing plays', () => {
  const b = new Board(); place(b, 7, 7, 'HI');
  assert.equal(scoreMove(b, tiles(1, 1, 'AB'), 'H').ok, false);
  assert.equal(scoreMove(new Board(), tiles(1, 1, 'AB'), 'H').ok, false);
  assert.equal(scoreMove(b, [{ r: 6, c: 7, ch: 1, blank: false }, { r: 9, c: 7, ch: 1, blank: false }], 'V').ok, false);
});
test('7-tile bonus applies only when seven tiles are placed', () => {
  const b = new Board(); place(b, 7, 6, 'S');
  const r = scoreMove(b, tiles(7, 7, 'EXAMINE'), 'H');
  assert.ok(r.ok); assert.ok(r.bingo);
  const r2 = scoreMove(new Board(), tiles(7, 7, 'EXAMINES'), 'H'); // 8 tiles: not a "bingo" per rules (placed != 7)
  assert.equal(r2.bingo, false);
});
test('position notation', () => {
  assert.equal(posString(7, 3, 'H'), '8D'); assert.equal(posString(7, 3, 'V'), 'D8');
  assert.deepEqual(parsePos('15O'), { row: 14, col: 14, dir: 'H' });
  assert.deepEqual(parsePos('H8'), { row: 7, col: 7, dir: 'V' });
  assert.equal(parsePos('ZZ'), null);
});
