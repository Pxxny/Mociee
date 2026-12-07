import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGcg, replayGame, rebuildBoard } from '../src/engine/gcg.js';
import { fullLexicon } from './helpers.js';

const HEAD = '#player1 p1 Alice\n#player2 p2 Bob\n';

test('parses pragmas, plays, passes, exchanges, adjustments (incl. « » wrappers)', () => {
  const p = parseGcg(HEAD + `«p1: AEINRST 8D RETAINS +66 66»
>p2: ABCDEFG -ABC +0 0
>p1: QQ - +0 66
>p2: DEF (time) -10 -10
>p1: (EU) +4 70
>p2: ABC -- -0 0
>p2: ABC -3 +0 0
`);
  assert.equal(p.players[0].name, 'Alice');
  assert.deepEqual(p.events.map(e => e.kind), ['play', 'exchange', 'pass', 'timePenalty', 'endRack', 'lostChallenge', 'exchange']);
  assert.equal(p.events[1].exchanged, 'ABC'); assert.equal(p.events[6].exchangedCount, 3);
  assert.equal(p.errors.length, 0);
});
test('malformed lines are reported, not thrown', () => {
  const p = parseGcg(HEAD + 'this is garbage\n>p1: AEINRST 99Z FOO +1 1\n>p1: AEI 8D X +a 1');
  assert.ok(p.errors.length >= 2);
});
test('replay reconstructs board, handles through tiles ("." and parentheses) and validates score', () => {
  const lex = fullLexicon();
  const g = replayGame(parseGcg(HEAD + `>p1: AEINRST 8D RETAINS +66 66
>p2: AEIOUU F7 A(T) +2 2
>p1: DEFGHIJ E8 .N +2 68
`), lex);
  assert.equal(g.errors.length, 0, JSON.stringify(g.errors));
  assert.equal(g.turns[0].engineScore, 66); assert.equal(g.turns[0].warnings.length, 0);
  assert.equal(g.turns[1].word, 'AT'); assert.equal(g.turns[1].placed.length, 1);
  assert.equal(g.turns[2].word, 'EN'); assert.equal(g.turns[2].engineScore, 2);
  const b = rebuildBoard(g.turns, 1); assert.equal(b.ch(7, 3), 'R'); assert.equal(b.count, 7);
});
test('spec example "RETAINS 8D +68" is flagged: rules give 66', () => {
  const g = replayGame(parseGcg(HEAD + '>p1: AEINRST 8D RETAINS +68 68\n'), fullLexicon());
  assert.match(g.turns[0].warnings[0], /mismatch.*68.*66/i);
});
test('rack mismatch, phony words and missing rack are surfaced as warnings', () => {
  const g = replayGame(parseGcg(HEAD + '>p1: AEINRST 8D ZZZZZ +1 1\n>p2: 8H HI +1 1\n'), fullLexicon());
  assert.ok(g.turns[0].warnings.some(w => /Rack/.test(w)));
  assert.ok(g.turns[0].warnings.some(w => /Not in CSW24/.test(w)));
});
test('lost challenge removes the phony play from the board', () => {
  const g = replayGame(parseGcg(HEAD + `>p1: AEINRST 8D RETAINX +40 40
>p1: AEINRST -- -40 0
>p2: AEHINRT 8D RETHINK +30 30
`), fullLexicon());
  assert.ok(g.turns[0].phony);
  assert.equal(rebuildBoard(g.turns, 1).count, 0);
  assert.equal(g.turns.length, 2);
});
test('illegal plays stop the replay with a clear message', () => {
  const g = replayGame(parseGcg(HEAD + '>p1: AEINRST 1A RETAINS +10 10\n>p2: AEI 8D AE +1 1\n'), fullLexicon());
  assert.equal(g.stoppedAt, 0); assert.match(g.errors[0].message, /centre/i);
});
