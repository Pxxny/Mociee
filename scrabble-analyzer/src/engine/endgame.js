// Depth-limited negamax / alpha-beta endgame solver (empty bag, opponent rack known exactly).
// When the depth or node budget runs out the leaf value is an estimate -> results are flagged `exact:false`.
import { generateMoves } from './movegen.js';
import { subtractUsed } from './equity.js';
import { applyMove } from './sim.js';
import { rackValue } from './leave.js';

export function solveEndgame({ board, myRack, oppRack, lex, roots, depth = 4, breadth = 7, budget = 4000 }) {
  let nodes = 0, truncated = false;
  const leaf = (mine, theirs) => 0.5 * (rackValue(theirs) - rackValue(mine));
  const isEmpty = (r) => { for (let i = 0; i < 27; i++) if (r[i]) return false; return true; };

  function search(b, mine, theirs, d, alpha, beta, passes) {
    nodes++;
    if (d <= 0 || nodes > budget) { if (nodes > budget || d <= 0) truncated = true; return leaf(mine, theirs); }
    let moves = generateMoves(b, mine, lex);
    moves.sort((x, y) => y.score - x.score); if (moves.length > breadth) moves = moves.slice(0, breadth);
    let best = -Infinity;
    for (const m of moves) {
      const left = subtractUsed(mine, m.used);
      let v;
      if (isEmpty(left)) v = m.score + 2 * rackValue(theirs);
      else v = m.score - search(applyMove(b, m), theirs, left, d - 1, -beta, -alpha, 0);
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) return best;
    }
    const pv = passes >= 1 ? rackValue(theirs) - rackValue(mine) : -search(b, theirs, mine, d - 1, -beta, -alpha, 1);
    return Math.max(best, pv);
  }

  return roots.map(m => {
    nodes = 0; truncated = false;
    let v;
    if (m.type === 'pass') v = -search(board, oppRack, myRack, depth - 1, -1e9, 1e9, 1);
    else {
      const left = subtractUsed(myRack, m.used);
      if (!left) return { value: null, exact: false };
      v = isEmpty(left) ? m.score + 2 * rackValue(oppRack) : m.score - search(applyMove(board, m), oppRack, left, depth - 1, -1e9, 1e9, 0);
    }
    return { value: v, exact: !truncated, nodes };
  });
}
