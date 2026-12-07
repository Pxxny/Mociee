import { SIZE } from './constants.js';

/** 15x15 board. letters: 0 empty, 1..26 = A..Z. blank[idx]=1 if the tile is a blank. */
export class Board {
  constructor() { this.letters = new Uint8Array(SIZE * SIZE); this.blank = new Uint8Array(SIZE * SIZE); this.count = 0; }
  clone() { const b = new Board(); b.letters.set(this.letters); b.blank.set(this.blank); b.count = this.count; return b; }
  inb(r, c) { return r >= 0 && c >= 0 && r < SIZE && c < SIZE; }
  isEmpty(r, c) { return this.letters[r * SIZE + c] === 0; }
  isBoardEmpty() { return this.count === 0; }
  place(r, c, letter1, isBlank) {
    const i = r * SIZE + c;
    if (this.letters[i] === 0) this.count++;
    this.letters[i] = letter1; this.blank[i] = isBlank ? 1 : 0;
  }
  remove(r, c) {
    const i = r * SIZE + c;
    if (this.letters[i] !== 0) this.count--;
    this.letters[i] = 0; this.blank[i] = 0;
  }
  transposed() {
    const t = new Board(); t.count = this.count;
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
      t.letters[c * SIZE + r] = this.letters[r * SIZE + c];
      t.blank[c * SIZE + r] = this.blank[r * SIZE + c];
    }
    return t;
  }
  /** Character at square: uppercase natural, lowercase blank, '' empty */
  ch(r, c) {
    const i = r * SIZE + c; const l = this.letters[i];
    if (!l) return '';
    const s = String.fromCharCode(64 + l);
    return this.blank[i] ? s.toLowerCase() : s;
  }
  /** Counts of tiles on board by rack index (0..25 letters, 26 blank) */
  tileCounts() {
    const cnt = new Int8Array(27);
    for (let i = 0; i < SIZE * SIZE; i++) if (this.letters[i]) cnt[this.blank[i] ? 26 : this.letters[i] - 1]++;
    return cnt;
  }
  toRows() {
    const rows = [];
    for (let r = 0; r < SIZE; r++) { let s = ''; for (let c = 0; c < SIZE; c++) s += this.ch(r, c) || '.'; rows.push(s); }
    return rows;
  }
  static fromRows(rows) {
    const b = new Board();
    rows.forEach((row, r) => [...row].forEach((ch, c) => {
      if (ch !== '.' && ch !== ' ') b.place(r, c, ch.toUpperCase().charCodeAt(0) - 64, ch !== ch.toUpperCase());
    }));
    return b;
  }
}
