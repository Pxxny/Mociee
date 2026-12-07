// Rack-leave valuation.
// IMPORTANT: no self-play-trained leave table ships with this project. By default a documented
// heuristic is used and reported as such (leaveModel.source === 'heuristic'). A trained table
// (JSON map "SORTED-LEAVE" -> value, '?' = blank) can be loaded with LeaveModel.withTable().
import { VOWELS, TILE_VALUES, BLANK } from './constants.js';

const SINGLE = { A: 0, B: -2, C: 0, D: 0.5, E: 1, F: -2, G: -2.5, H: 0.5, I: -0.5, J: -2.5, K: -1.5, L: 0.5, M: 0, N: 0.5, O: -1.5, P: -0.5, Q: -7, R: 1.5, S: 8, T: 0, U: -3.5, V: -5.5, W: -3.5, X: 3, Y: -1, Z: 4.5, '?': 25 };
const SINGLE_ARR = Float64Array.from([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ?'].map(l => SINGLE[l]));

export function leaveKey(counts) {
  let s = '';
  for (let i = 0; i < 27; i++) if (counts[i]) s += (i === BLANK ? '?' : String.fromCharCode(65 + i)).repeat(counts[i]);
  return s;
}

function heuristic(counts) {
  let n = 0, v = 0, cons = 0, vow = 0;
  for (let i = 0; i < 27; i++) {
    const k = counts[i]; if (!k) continue;
    n += k; v += SINGLE_ARR[i] * k;
    if (i !== BLANK) { if (VOWELS.has(i)) vow += k; else cons += k; }
    if (k > 1 && i !== BLANK) { // duplicate-tile penalty
      const extra = k - 1;
      v -= extra * (VOWELS.has(i) ? 3.2 : (i === 18 ? 1 : 1.8));
      if (k > 2) v -= (k - 2) * 2;
    }
  }
  if (counts[BLANK] > 1) v -= 6; // second blank is worth less than the first
  if (counts[16] && counts[20]) v += 5; // Q with U
  if (n >= 3) { // vowel/consonant balance
    const ideal = 0.42 * n;
    const off = Math.abs(vow - ideal);
    v -= 1.6 * Math.max(0, off - 1);
  }
  if (n > 0 && n <= 2 && cons === 0 && vow >= 2) v -= 1; // lone vowels
  return v;
}

export class LeaveModel {
  constructor(source = 'heuristic', table = null, name = 'built-in heuristic') { this.source = source; this.table = table; this.name = name; }
  static withTable(obj, name = 'custom table') { return new LeaveModel('table', new Map(Object.entries(obj)), name); }
  value(counts) {
    if (this.table) { const t = this.table.get(leaveKey(counts)); if (t !== undefined) return t; }
    return heuristic(counts);
  }
  get description() {
    return this.source === 'table' ? `Trained leave table (${this.name}); heuristic fallback for missing leaves`
      : 'Heuristic leave values (no self-play trained leave table installed)';
  }
}

export function rackValue(counts) { // sum of face values (blank 0)
  let s = 0; for (let i = 0; i < 26; i++) s += counts[i] * TILE_VALUES[i]; return s;
}
