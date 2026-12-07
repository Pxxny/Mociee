// Static equity:  Equity = Score + Leave Value + Endgame Adjustment
import { BLANK } from './constants.js';
import { leaveKey, rackValue } from './leave.js';
import { movePlaced } from './movegen.js';

export function rackFromString(s) {
  const r = new Int8Array(27);
  for (const ch of s) { if (ch === '?' ) r[BLANK]++; else if (/[A-Za-z]/.test(ch)) r[ch.toUpperCase().charCodeAt(0) - 65]++; }
  return r;
}
export function rackToString(r) { return leaveKey(r); }

export function subtractUsed(rack, used) {
  const out = Int8Array.from(rack);
  for (const ch of used) { const i = ch === '?' ? BLANK : ch.charCodeAt(0) - 65; out[i]--; if (out[i] < 0) return null; }
  return out;
}

/**
 * ctx: { leave: LeaveModel, bag: tiles in bag BEFORE the move, oppRackValue: face value of opponent's tiles (known only when bag==0) }
 */
export function equityOfPlay(move, rack, ctx) {
  const left = subtractUsed(rack, move.used);
  if (!left) return null;
  const leaveStr = leaveKey(left);
  let leaveValue = 0, adj = 0;
  if (ctx.bag === 0) { // endgame: leave is replaced by the endgame adjustment
    if (leaveStr === '') adj = 2 * ctx.oppRackValue; else adj = -rackValue(left);
  } else leaveValue = ctx.leave.value(left);
  return { ...move, leave: leaveStr, leaveValue, adj, equity: move.score + leaveValue + adj };
}

/** Best exchange = the kept subset with the highest leave value (needs >=7 tiles in the bag). */
export function bestExchange(rack, ctx) {
  if (ctx.bag < 7) return null;
  const idx = []; for (let i = 0; i < 27; i++) if (rack[i]) idx.push(i);
  const keep = new Int8Array(27); let best = null;
  const rec = (p) => {
    if (p === idx.length) {
      let total = 0; for (const i of idx) total += keep[i];
      const all = idx.reduce((a, i) => a + rack[i], 0);
      if (total === all) return; // must exchange at least one tile
      const v = ctx.leave.value(keep);
      if (!best || v > best.leaveValue) {
        const ex = new Int8Array(27); for (const i of idx) ex[i] = rack[i] - keep[i];
        best = { type: 'exchange', score: 0, leave: leaveKey(keep), leaveValue: v, adj: 0, equity: v, exchanged: leaveKey(ex), used: leaveKey(ex), nTiles: all - total };
      }
      return;
    }
    const i = idx[p];
    for (let k = 0; k <= rack[i]; k++) { keep[i] = k; rec(p + 1); }
    keep[i] = 0;
  };
  rec(0);
  return best;
}

export function passMove(rack, ctx) {
  const v = ctx.bag === 0 ? -rackValue(rack) : ctx.leave.value(rack);
  return { type: 'pass', score: 0, leave: leaveKey(rack), leaveValue: ctx.bag === 0 ? 0 : v, adj: ctx.bag === 0 ? v : 0, equity: v, used: '', nTiles: 0 };
}

/** Full candidate list sorted by equity (plays + best exchange + pass). Reuses generated plays. */
export function rankCandidates(plays, rack, ctx) {
  const list = [];
  for (const p of plays) { const e = equityOfPlay(p, rack, ctx); if (e) list.push(e); }
  const ex = bestExchange(rack, ctx); if (ex) list.push(ex);
  list.push(passMove(rack, ctx));
  list.sort((a, b) => b.equity - a.equity || b.score - a.score);
  return list;
}

export { movePlaced };
