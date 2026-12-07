// Monte Carlo simulation (ply-limited, common random numbers, statistical pruning).
// Win% here = share of trials in which (current lead + simulated spread + horizon leave equity) > 0.
// It is a PLY-LIMITED estimate, not a full playout to the end of the game; the UI labels it as such.
import { Board } from './board.js';
import { generateMoves, movePlaced } from './movegen.js';
import { equityOfPlay, subtractUsed } from './equity.js';
import { leaveKey } from './leave.js';

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function applyMove(board, move) {
  const b = board.clone();
  if (move.type === 'play') for (const t of movePlaced(move)) b.place(t.r, t.c, t.ch, t.blank);
  return b;
}

function bestReply(board, rack, lex, ctx) {
  const plays = generateMoves(board, rack, lex);
  let best = null;
  for (const p of plays) {
    const e = equityOfPlay(p, rack, ctx);
    if (e && (!best || e.equity > best.equity)) best = e;
  }
  return best; // null => no play (pass)
}

function expand(counts, draw) { const a = []; for (let i = 0; i < 27; i++) for (let k = 0; k < counts[i]; k++) a.push(i); return a; }

/**
 * @returns {Promise<Array<{index,mean,se,n,winPct,pruned}>>}
 */
export async function simulate({ board, rack, unseen, candidates, lex, leave, iterations = 50, plies = 2, lead = 0, seed = 1, protect = new Set(), shouldCancel = () => false, yieldFn = null, onTick = null }) {
  const pool = expand(unseen);
  const st = candidates.map(() => ({ xs: [], active: true, wins: 0 }));
  const k = Math.min(7, pool.length);
  const rng = mulberry32(seed);
  const rackBase = Int8Array.from(rack);
  for (let s = 0; s < iterations; s++) {
    if (shouldCancel()) break;
    const order = pool.slice();
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const opp = new Int8Array(27); for (let i = 0; i < k; i++) opp[order[i]]++;
    const bag = order.slice(k);
    for (let ci = 0; ci < candidates.length; ci++) {
      const S = st[ci]; if (!S.active) continue;
      const cand = candidates[ci];
      const L1 = subtractUsed(rackBase, cand.used); if (!L1) { S.active = false; continue; }
      const b2 = applyMove(board, cand);
      const n = cand.type === 'play' ? cand.nTiles : cand.type === 'exchange' ? cand.nTiles : 0;
      const bagAfter = bag.length - n;
      const octx = { leave, bag: Math.max(1, bagAfter), oppRackValue: 0 };
      const reply = bestReply(b2, opp, lex, octx);
      let s2 = 0, L2 = opp, b3 = b2;
      if (reply) { s2 = reply.score; L2 = subtractUsed(opp, reply.used); b3 = applyMove(b2, reply); }
      let spread = cand.score - s2 + leave.value(L1) - leave.value(L2);
      if (plies >= 3 && bagAfter > 0) {
        const mine = Int8Array.from(L1);
        for (let d = 0; d < n && d < bag.length; d++) mine[bag[d]]++;
        const mctx = { leave, bag: Math.max(1, bagAfter - (reply ? reply.nTiles : 0)), oppRackValue: 0 };
        const mine3 = bestReply(b3, mine, lex, mctx);
        if (mine3) spread = cand.score - s2 + mine3.score + leave.value(subtractUsed(mine, mine3.used)) - leave.value(L2);
        else spread = cand.score - s2 + leave.value(mine) - leave.value(L2);
      }
      S.xs.push(spread);
      if (lead + spread > 0) S.wins++; else if (lead + spread === 0) S.wins += 0.5;
    }
    // statistical pruning (paired difference vs the current leader)
    if (s >= 19 && (s + 1) % 10 === 0 && s + 1 < iterations) {
      let li = -1, lm = -Infinity;
      st.forEach((S, i) => { if (S.active) { const m = S.xs.reduce((a, b) => a + b, 0) / S.xs.length; if (m > lm) { lm = m; li = i; } } });
      st.forEach((S, i) => {
        if (!S.active || i === li || protect.has(i)) return;
        const n = Math.min(S.xs.length, st[li].xs.length); if (n < 20) return;
        let m = 0, v = 0; const d = []; for (let j = 0; j < n; j++) { d.push(S.xs[j] - st[li].xs[j]); m += d[j]; } m /= n;
        for (const x of d) v += (x - m) * (x - m); const se = Math.sqrt(v / (n - 1) / n);
        if (m < -2.58 * se) S.active = false;
      });
    }
    if (onTick) onTick(s + 1, iterations, st.filter(x => x.active).length);
    if (yieldFn && s % 5 === 4) await yieldFn();
  }
  return st.map((S, i) => {
    const n = S.xs.length; const mean = n ? S.xs.reduce((a, b) => a + b, 0) / n : null;
    let se = null; if (n > 1) { let v = 0; for (const x of S.xs) v += (x - mean) ** 2; se = Math.sqrt(v / (n - 1) / n); }
    return { index: i, mean, se, n, winPct: n ? S.wins / n : null, pruned: !S.active };
  });
}
