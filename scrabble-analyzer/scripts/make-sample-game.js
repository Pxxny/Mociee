// Generates a legal self-play game (GCG) with the engine, for demos and tests.
// Usage: node scripts/make-sample-game.js [seed] [outfile] [strongName] [weakName]
// Player 1 plays the best static-equity move; Player 2 picks among the top plays at random,
// so the review has real mistakes to find. Nothing here is hard-coded analysis.
import fs from 'node:fs';
import { Lexicon } from '../src/engine/lexicon.js';
import { Board } from '../src/engine/board.js';
import { generateMoves, movePlaced } from '../src/engine/movegen.js';
import { rankCandidates, rackToString, subtractUsed } from '../src/engine/equity.js';
import { LeaveModel, rackValue } from '../src/engine/leave.js';
import { TILE_COUNTS } from '../src/engine/constants.js';
import { mulberry32 } from '../src/engine/sim.js';
import { posString } from '../src/engine/scoring.js';

export function playGame({ lex, seed = 1, names = ['Strong', 'Casual'], skill = [0, 6] }) {
  const rng = mulberry32(seed), leave = new LeaveModel();
  const bag = []; for (let i = 0; i < 27; i++) for (let k = 0; k < TILE_COUNTS[i]; k++) bag.push(i);
  for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
  const racks = [new Int8Array(27), new Int8Array(27)];
  const draw = (p) => { let n = 0; for (let i = 0; i < 27; i++) n += racks[p][i]; while (n < 7 && bag.length) { racks[p][bag.pop()]++; n++; } };
  draw(0); draw(1);
  const board = new Board(); const cum = [0, 0]; const lines = []; let passes = 0, p = 0;
  const nick = ['p1', 'p2'];
  while (true) {
    const rack = racks[p]; const rs = rackToString(rack).split('').sort().join('').replace(/\?/g, '?');
    const ctx = { leave, bag: bag.length - 7 > 0 ? bag.length : 0, oppRackValue: 0 };
    ctx.bag = bag.length; // bag size (opponent rack excluded)
    if (bag.length === 0) { const un = new Int8Array(27); for (let i = 0; i < 27; i++) un[i] = racks[1 - p][i]; ctx.oppRackValue = rackValue(un); }
    const ranked = rankCandidates(generateMoves(board, rack, lex), rack, ctx);
    const k = skill[p]; let pick = ranked[0];
    if (k > 0) { const plays = ranked.filter(m => m.type === 'play'); if (plays.length) pick = plays[Math.floor(rng() * Math.min(k, plays.length))]; }
    const rackStr = rs;
    if (pick.type === 'play') {
      passes = 0; cum[p] += pick.score;
      const placed = movePlaced(pick); let word = '';
      const dr = pick.dir === 'V' ? 1 : 0, dc = pick.dir === 'H' ? 1 : 0;
      for (let i = 0; i < pick.word.length; i++) { const r = pick.row + dr * i, c = pick.col + dc * i; word += board.isEmpty(r, c) ? pick.word[i] : '.'; }
      lines.push(`>${nick[p]}: ${rackStr} ${posString(pick.row, pick.col, pick.dir)} ${word} +${pick.score} ${cum[p]}`);
      for (const t of placed) board.place(t.r, t.c, t.ch, t.blank);
      const left = subtractUsed(rack, pick.used); racks[p] = left; draw(p);
    } else if (pick.type === 'exchange') {
      passes = 0; lines.push(`>${nick[p]}: ${rackStr} -${pick.exchanged.split('').sort().join('')} +0 ${cum[p]}`);
      const left = subtractUsed(rack, pick.used); racks[p] = left; draw(p);
      for (let i = 0; i < 27; i++) for (let q = 0; q < rack[i] - left[i]; q++) bag.unshift(i);
    } else { passes++; lines.push(`>${nick[p]}: ${rackStr} - +0 ${cum[p]}`); }
    let n = 0; for (let i = 0; i < 27; i++) n += racks[p][i];
    if (n === 0 && bag.length === 0) {
      const o = 1 - p; const v = rackValue(racks[o]); const orack = rackToString(racks[o]);
      cum[p] += v; cum[o] -= v;
      lines.push(`>${nick[p]}: (${orack}) +${v * 1} ${cum[p]}`);
      lines.push(`>${nick[o]}: (${orack}) -${v} ${cum[o]}`);
      break;
    }
    if (passes >= 6 || lines.length > 120) break;
    p = 1 - p;
  }
  const head = [`#character-encoding UTF-8`, `#player1 p1 ${names[0]}`, `#player2 p2 ${names[1]}`, `#lexicon CSW24`, `#title Self-play sample (seed ${seed})`];
  return { gcg: head.concat(lines).join('\n') + '\n', scores: cum };
}

if (process.argv[1] && process.argv[1].endsWith('make-sample-game.js')) {
  const seed = +(process.argv[2] || 7), out = process.argv[3] || 'samples/selfplay-sample.gcg';
  const lex = Lexicon.fromText('CSW24', fs.readFileSync(new URL('../data/CSW24.txt', import.meta.url), 'utf8'));
  const g = playGame({ lex, seed, names: [process.argv[4] || 'Engine Strong', process.argv[5] || 'Engine Casual'] });
  fs.writeFileSync(out, g.gcg); console.log(`wrote ${out}  final ${g.scores.join(' - ')}`);
}
