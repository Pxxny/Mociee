// Compact trie (DAWG-like layout using rank/popcount over a 26-bit child mask).
// Children of each node are contiguous, so the whole lexicon is two typed arrays.
export const TERM = 1 << 26;

function popcnt(x) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export class Lexicon {
  constructor(name, mask, first, words) {
    this.name = name; this.mask = mask; this.first = first; this.words = words;
    this._anagrams = null;
  }

  /** Build from newline separated word list (A-Z only; other lines ignored). */
  static fromText(name, text) {
    const list = [];
    for (const line of text.split('\n')) {
      const w = line.trim().toUpperCase();
      if (w.length >= 2 && w.length <= 15 && /^[A-Z]+$/.test(w)) list.push(w);
    }
    if (!list.length) throw new Error(`Lexicon ${name} is empty or has no valid words`);
    list.sort();
    const words = [];
    for (let i = 0; i < list.length; i++) if (i === 0 || list[i] !== list[i - 1]) words.push(list[i]);
    const qLo = [0], qHi = [words.length], qD = [0];
    const mask = [], first = [];
    for (let i = 0; i < qLo.length; i++) {
      let lo = qLo[i]; const hi = qHi[i], d = qD[i]; let m = 0;
      if (words[lo].length === d) { m |= TERM; lo++; }
      first.push(qLo.length);
      let j = lo;
      while (j < hi) {
        const c = words[j].charCodeAt(d) - 65; let k = j + 1;
        while (k < hi && words[k].charCodeAt(d) - 65 === c) k++;
        m |= 1 << c; qLo.push(j); qHi.push(k); qD.push(d + 1); j = k;
      }
      mask.push(m);
    }
    return new Lexicon(name, Int32Array.from(mask), Int32Array.from(first), words);
  }

  get size() { return this.words.length; }
  get nodeCount() { return this.mask.length; }
  child(node, c) {
    const m = this.mask[node];
    if (!((m >>> c) & 1)) return -1;
    return this.first[node] + popcnt(m & ((1 << c) - 1));
  }
  isTerminal(node) { return (this.mask[node] & TERM) !== 0; }
  walk(str) {
    let n = 0;
    for (let i = 0; i < str.length; i++) {
      n = this.child(n, str.charCodeAt(i) - 65);
      if (n < 0) return -1;
    }
    return n;
  }
  hasWord(w) {
    w = w.toUpperCase();
    if (w.length < 2) return false;
    const n = this.walk(w);
    return n >= 0 && this.isTerminal(n);
  }
  /** Letters that can be appended to make a word (back hooks) */
  backHooks(w) {
    const n = this.walk(w.toUpperCase()); if (n < 0) return [];
    const out = [];
    for (let c = 0; c < 26; c++) { const k = this.child(n, c); if (k >= 0 && this.isTerminal(k)) out.push(String.fromCharCode(65 + c)); }
    return out;
  }
  frontHooks(w) {
    w = w.toUpperCase(); const out = [];
    for (let c = 0; c < 26; c++) { const t = String.fromCharCode(65 + c) + w; if (this.hasWord(t)) out.push(String.fromCharCode(65 + c)); }
    return out;
  }
  /** Anagrams of a word (same letters, same length) present in the lexicon. */
  anagrams(w) {
    w = w.toUpperCase().replace(/[^A-Z]/g, '');
    if (!this._anagrams) {
      const m = new Map();
      for (const x of this.words) {
        const k = [...x].sort().join('');
        const a = m.get(k); if (a) a.push(x); else m.set(k, [x]);
      }
      this._anagrams = m;
    }
    return (this._anagrams.get([...w].sort().join('')) || []).filter(x => x !== w);
  }
}
