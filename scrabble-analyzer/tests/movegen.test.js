import test from 'node:test';
import assert from 'node:assert/strict';
import { Board } from '../src/engine/board.js';
import { generateMoves, movePlaced } from '../src/engine/movegen.js';
import { scoreMove } from '../src/engine/scoring.js';
import { rackFromString } from '../src/engine/equity.js';
import { mulberry32 } from '../src/engine/sim.js';
import { fullLexicon, miniLexicon, place } from './helpers.js';

// Independent, dictionary-driven brute force (different algorithm from the trie generator).
function bruteForce(board, rackStr, lex) {
  const rack = rackFromString(rackStr); const found = new Map();
  for (const dir of ['H', 'V']) for (const w of lex.words) for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) {
    const dr = dir === 'V' ? 1 : 0, dc = dir === 'H' ? 1 : 0;
    const er = r + dr * w.length, ec = c + dc * w.length;
    if (er > 15 || ec > 15) continue;
    const slots = []; let ok = true;
    for (let i = 0; i < w.length; i++) {
      const rr = r + dr * i, cc = c + dc * i, x = w.charCodeAt(i) - 65;
      if (!board.isEmpty(rr, cc)) { if (board.letters[rr * 15 + cc] - 1 !== x) { ok = false; break; } } else slots.push({ r: rr, c: cc, ch: x + 1 });
    }
    if (!ok || !slots.length || slots.length > 7) continue;
    const rec = (k, cnt, placed) => {
      if (k === slots.length) {
        const sc = scoreMove(board, placed, dir);
        if (!sc.ok || sc.words.some(x => !lex.hasWord(x.word))) return;
        if (placed.length === 1 && sc.dir !== dir) return; // single tile counted once (H preferred)
        const word = sc.mainWord; const key = `${sc.dir}|${sc.row}|${sc.col}|${word}|${sc.score}`;
        found.set(key, true); return;
      }
      const s = slots[k], x = s.ch - 1;
      if (cnt[x] > 0) { cnt[x]--; rec(k + 1, cnt, [...placed, { ...s, blank: false }]); cnt[x]++; }
      if (cnt[26] > 0) { cnt[26]--; rec(k + 1, cnt, [...placed, { ...s, blank: true }]); cnt[26]++; }
    };
    rec(0, Int8Array.from(rack), []);
  }
  return found;
}
function engineKeys(board, rackStr, lex) {
  const keys = new Map();
  for (const m of generateMoves(board, rackFromString(rackStr), lex)) {
    // single-tile plays: prefer the H orientation, as the engine does when both words exist
    keys.set(`${m.dir}|${m.row}|${m.col}|${m.word}|${m.score}`, true);
  }
  return keys;
}

test('first move generation on empty board matches brute force', () => {
  const lex = miniLexicon();
  for (const rack of ['AEINRST', 'DOLHEAN', 'AE?RTNS']) {
    const b = new Board();
    const bf = bruteForce(b, rack, lex), en = engineKeys(b, rack, lex);
    // the empty board is symmetric: engine only emits horizontal plays
    const bfH = new Set([...bf.keys()].filter(k => k.startsWith('H|')));
    assert.deepEqual(new Set([...en.keys()].sort()), new Set([...bfH].sort()), `rack ${rack}`);
  }
});

test('random mid-game positions: generator == brute force (words, positions, scores)', () => {
  const lex = miniLexicon('AEINORSTDLH', 5);
  const rng = mulberry32(42);
  for (let g = 0; g < 4; g++) {
    const b = new Board();
    const letters = 'AEINORSTDLHAEIOSTRN';
    for (let turn = 0; turn < 5; turn++) {
      const rs = Array.from({ length: 7 }, () => letters[Math.floor(rng() * letters.length)]).join('');
      const mv = generateMoves(b, rackFromString(rs), lex);
      if (!mv.length) continue;
      const m = mv[Math.floor(rng() * mv.length)];
      for (const t of movePlaced(m)) b.place(t.r, t.c, t.ch, t.blank);
    }
    const rs = Array.from({ length: 6 }, () => letters[Math.floor(rng() * letters.length)]).join('') + (g % 2 ? '?' : '');
    const bf = bruteForce(b, rs, lex), en = engineKeys(b, rs, lex);
    const onlyBF = [...bf.keys()].filter(k => !en.has(k)), onlyEn = [...en.keys()].filter(k => !bf.has(k));
    assert.deepEqual({ onlyBF: onlyBF.slice(0, 5), onlyEn: onlyEn.slice(0, 5) }, { onlyBF: [], onlyEn: [] }, `game ${g} rack ${rs} board\n${b.toRows().join('\n')}`);
    assert.ok(en.size > 0);
  }
});

test('incremental generator score equals the independent scorer for every move (full CSW24)', () => {
  const lex = fullLexicon(); const b = new Board();
  place(b, 7, 3, 'RETAINS'); place(b, 4, 5, 'QUOTH', 'V'); // QUOTH crosses T at (7,5)? Q(4,5) U(5,5) O(6,5) T(7,5) H(8,5)
  const rack = rackFromString('?DEILNO');
  const moves = generateMoves(b, rack, lex);
  assert.ok(moves.length > 500);
  for (const m of moves) {
    const sc = scoreMove(b, movePlaced(m), m.dir);
    assert.ok(sc.ok, `${m.word} illegal: ${sc.error}`);
    assert.equal(sc.score, m.score, `${m.word} ${m.row},${m.col} ${m.dir}`);
    assert.ok(sc.words.every(w => lex.hasWord(w.word)), `${m.word} forms an invalid word`);
  }
});

test('blanks are produced as lowercase and cost nothing', () => {
  const lex = fullLexicon();
  const mv = generateMoves(new Board(), rackFromString('?QUIZ'), lex);
  assert.ok(mv.some(m => m.word === 'QUIZ') && mv.some(m => /[a-z]/.test(m.word)));
});

test('empty rack yields no moves; unplayable rack yields none on empty board', () => {
  assert.equal(generateMoves(new Board(), rackFromString(''), fullLexicon()).length, 0);
  assert.equal(generateMoves(new Board(), rackFromString('VVVVVVV'), fullLexicon()).length, 0);
});
