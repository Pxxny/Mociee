import { s } from './dom.js';
import { PREMIUM, PREMIUM_NAMES, TILE_VALUES } from '../engine/constants.js';

const CELL = 40, M = 26, N = 15, W = M * 2 + CELL * N;

/** Creates the SVG board. Returns { el, update({board, highlight, ghost, cross, phony, dim}) } */
export function createBoard({ onSquare } = {}) {
  const svg = s('svg', { viewBox: `0 0 ${W} ${W}`, class: 'board-svg', role: 'img', 'aria-label': 'Scrabble board 15x15' });
  const gSq = s('g'), gLab = s('g'), gTiles = s('g'), gOver = s('g'), gHit = s('g');
  svg.append(gSq, gLab, gTiles, gOver, gHit);
  if (onSquare) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const hit = s('rect', { x: M + c * CELL, y: M + r * CELL, width: CELL, height: CELL, class: 'hit' });
    hit.addEventListener('click', () => onSquare(r, c)); gHit.append(hit);
  }
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const p = PREMIUM[r * N + c];
    const x = M + c * CELL, y = M + r * CELL;
    const cls = ['sq', ['', 'dl', 'tl', 'dw', 'tw'][p]].join(' ');
    gSq.append(s('rect', { x, y, width: CELL, height: CELL, class: cls }));
    if (p) gSq.append(s('text', { x: x + CELL / 2, y: y + CELL / 2 + 4, class: 'ptxt' }, PREMIUM_NAMES[p]));
    if (r === 7 && c === 7) gSq.append(s('text', { x: x + CELL / 2, y: y + CELL / 2 + 9, class: 'star' }, '★'));
  }
  for (let i = 0; i < N; i++) {
    gLab.append(s('text', { x: M + i * CELL + CELL / 2, y: 17, class: 'lab' }, String.fromCharCode(65 + i)));
    gLab.append(s('text', { x: 13, y: M + i * CELL + CELL / 2 + 4, class: 'lab' }, String(i + 1)));
  }
  const tile = (r, c, ch, blank, cls) => {
    const x = M + c * CELL, y = M + r * CELL; const g = s('g', { class: `tile ${cls || ''} ${blank ? 'blank' : ''}` });
    g.append(s('rect', { x: x + 2, y: y + 2, width: CELL - 4, height: CELL - 4, rx: 5 }));
    g.append(s('text', { x: x + CELL / 2 - (blank ? 0 : 1), y: y + CELL / 2 + 8, class: 'tl-ch' }, ch.toUpperCase()));
    if (!blank) g.append(s('text', { x: x + CELL - 7, y: y + CELL - 6, class: 'tl-v' }, String(TILE_VALUES[ch.toUpperCase().charCodeAt(0) - 65])));
    return g;
  };
  function update({ board, highlight = [], ghost = [], cross = [], phony = [], dim = false } = {}) {
    while (gTiles.firstChild) gTiles.removeChild(gTiles.firstChild);
    while (gOver.firstChild) gOver.removeChild(gOver.firstChild);
    for (const q of cross) gOver.append(s('rect', { x: M + q.c * CELL, y: M + q.r * CELL, width: CELL, height: CELL, class: 'cross-hl' }));
    if (board) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      if (board.isEmpty(r, c)) continue;
      const ch = board.ch(r, c); const hl = highlight.some(t => t.r === r && t.c === c);
      gTiles.append(tile(r, c, ch, board.blank[r * N + c], hl ? 'hl' : dim ? 'dim' : ''));
    }
    for (const t of phony) gTiles.append(tile(t.r, t.c, String.fromCharCode(64 + t.ch), t.blank, 'phony'));
    for (const t of ghost) gTiles.append(tile(t.r, t.c, String.fromCharCode(64 + t.ch), t.blank, 'ghost'));
  }
  update();
  return { el: svg, update };
}

export function tileEl(ch, { used = false, blank = false } = {}) {
  const el = document.createElement('span'); el.className = `rtile${used ? ' used' : ''}${blank ? ' blankt' : ''}`;
  const L = ch === '?' ? ' ' : ch;
  el.innerHTML = `${L}<sub>${ch === '?' ? 0 : TILE_VALUES[ch.charCodeAt(0) - 65]}</sub>`;
  return el;
}
