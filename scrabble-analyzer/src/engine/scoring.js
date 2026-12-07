import { SIZE, CENTER, PREMIUM, TILE_VALUES } from './constants.js';

/** Column letter / row number notation: horizontal "8D" (row 8, col D), vertical "D8". */
export function posString(row, col, dir) {
  const colL = String.fromCharCode(65 + col), rowN = row + 1;
  return dir === 'H' ? `${rowN}${colL}` : `${colL}${rowN}`;
}
export function parsePos(s) {
  let m = /^(\d{1,2})([A-Oa-o])$/.exec(s);
  if (m) return { row: +m[1] - 1, col: m[2].toUpperCase().charCodeAt(0) - 65, dir: 'H' };
  m = /^([A-Oa-o])(\d{1,2})$/.exec(s);
  if (m) return { row: +m[2] - 1, col: m[1].toUpperCase().charCodeAt(0) - 65, dir: 'V' };
  return null;
}

/**
 * Independent, straightforward scorer (used to verify GCG turns and to test the generator).
 * placed: [{r,c,ch(1..26),blank}]  board: board BEFORE the move.
 * Returns {ok, error?, score, words:[{word,score,main,r,c,dir}], bingo, mainWord}
 */
export function scoreMove(board, placed, dir, opts = {}) {
  if (!placed.length) return { ok: false, error: 'no tiles placed' };
  const b = board.clone(); const fresh = new Set();
  for (const t of placed) {
    if (!b.inb(t.r, t.c)) return { ok: false, error: 'tile off board' };
    if (!b.isEmpty(t.r, t.c)) return { ok: false, error: `square ${t.r + 1},${t.c + 1} already occupied` };
    b.place(t.r, t.c, t.ch, t.blank); fresh.add(t.r * SIZE + t.c);
  }
  const span = (r, c, d) => {
    const dr = d === 'V' ? 1 : 0, dc = d === 'H' ? 1 : 0;
    let r0 = r, c0 = c;
    while (b.inb(r0 - dr, c0 - dc) && !b.isEmpty(r0 - dr, c0 - dc)) { r0 -= dr; c0 -= dc; }
    let sum = 0, mult = 1, str = '', len = 0, rr = r0, cc = c0;
    while (b.inb(rr, cc) && !b.isEmpty(rr, cc)) {
      const i = rr * SIZE + cc; let v = b.blank[i] ? 0 : TILE_VALUES[b.letters[i] - 1];
      if (fresh.has(i)) { const p = PREMIUM[i]; if (p === 1) v *= 2; else if (p === 2) v *= 3; else if (p === 3) mult *= 2; else if (p === 4) mult *= 3; }
      sum += v; str += b.ch(rr, cc); rr += dr; cc += dc; len++;
    }
    return { word: str, len, score: sum * mult, r: r0, c: c0, dir: d };
  };
  let d = dir;
  if (placed.length === 1) { // single tile: choose the axis that forms a word
    const t = placed[0];
    const h = span(t.r, t.c, 'H'), v = span(t.r, t.c, 'V');
    if (h.len < 2 && v.len < 2) return { ok: false, error: 'single tile forms no word' };
    d = h.len >= 2 ? 'H' : 'V';
  }
  const first = placed[0];
  const main = span(first.r, first.c, d);
  for (const t of placed) {
    const inLine = d === 'H' ? (t.r === main.r && t.c >= main.c && t.c < main.c + main.len) : (t.c === main.c && t.r >= main.r && t.r < main.r + main.len);
    if (!inLine) return { ok: false, error: 'tiles are not in one contiguous line' };
  }
  if (main.len < 2) return { ok: false, error: 'main word shorter than 2 letters' };
  const words = [{ ...main, main: true }];
  let touches = false;
  if (main.len > placed.length) touches = true;
  const cd = d === 'H' ? 'V' : 'H';
  for (const t of placed) {
    const w = span(t.r, t.c, cd);
    if (w.len >= 2) { words.push({ ...w, main: false }); touches = true; }
  }
  if (board.isBoardEmpty()) {
    if (!fresh.has(CENTER * SIZE + CENTER)) return { ok: false, error: 'first move must cover the centre square' };
  } else if (!touches) return { ok: false, error: 'play is not connected to existing tiles' };
  const bingo = placed.length === 7;
  const score = words.reduce((s, w) => s + w.score, 0) + (bingo ? 50 : 0);
  return { ok: true, score, words, bingo, dir: d, row: main.r, col: main.c, mainWord: main.word };
}

/** Apply placed tiles to a board (mutates). */
export function applyPlaced(board, placed) { for (const t of placed) board.place(t.r, t.c, t.ch, t.blank); }
