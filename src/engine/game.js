// Playable game state: human vs bot with standard rules (bag, racks, exchange, pass, end-of-game scoring)
// and GCG export so the finished game goes straight into the review pipeline.
// Rules note: human plays are validated against the lexicon and rejected if invalid (no phony/challenge system).
import { TILE_COUNTS, BLANK } from './constants.js';
import { Board } from './board.js';
import { generateMoves, movePlaced } from './movegen.js';
import { rankCandidates, rackToString } from './equity.js';
import { rackValue, LeaveModel } from './leave.js';
import { scoreMove, posString } from './scoring.js';
import { mulberry32 } from './sim.js';

export const BOT_LEVELS = { easy: 'Easy', medium: 'Medium', strong: 'Strong' };

export class GameState {
  constructor({ lex, leave = new LeaveModel(), seed = (Date.now() & 0x7fffffff), level = 'medium', humanFirst = true, humanName = 'You' }) {
    this.lex = lex; this.leave = leave; this.level = level; this.seed = seed; this.rng = mulberry32(seed);
    this.h = humanFirst ? 0 : 1; this.b = 1 - this.h;
    this.names = ['', '']; this.names[this.h] = humanName || 'You'; this.names[this.b] = `Bot (${BOT_LEVELS[level] || level})`;
    this.board = new Board(); this.cum = [0, 0]; this.lines = []; this.history = []; this.scoreless = 0;
    this.over = false; this.result = null; this.turn = 0; this.lastPlaced = [];
    this.bag = []; for (let i = 0; i < 27; i++) for (let k = 0; k < TILE_COUNTS[i]; k++) this.bag.push(i);
    this.shuffle(this.bag);
    this.racks = [new Int8Array(27), new Int8Array(27)];
    this.draw(0); this.draw(1);
  }
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } }
  size(p) { let n = 0; for (let i = 0; i < 27; i++) n += this.racks[p][i]; return n; }
  draw(p) { while (this.size(p) < 7 && this.bag.length) this.racks[p][this.bag.pop()]++; }
  nick(p) { return `p${p + 1}`; }
  ctx(p) { return { leave: this.leave, bag: this.bag.length, oppRackValue: this.bag.length === 0 ? rackValue(this.racks[1 - p]) : 0 }; }
  rackStr(p) { return rackToString(this.racks[p]); }

  humanTurn() { return !this.over && this.turn === this.h; }
  botTurn() { return !this.over && this.turn === this.b; }

  /** placed: [{r,c,ch(1..26),blank}] */
  humanPlay(placed) {
    if (!this.humanTurn()) return { ok: false, error: 'Not your turn' };
    if (!placed || !placed.length) return { ok: false, error: 'Place at least one tile' };
    const need = new Int8Array(27);
    for (const t of placed) need[t.blank ? BLANK : t.ch - 1]++;
    for (let i = 0; i < 27; i++) if (need[i] > this.racks[this.h][i]) return { ok: false, error: 'Tiles are not in your rack' };
    const sameRow = placed.every(t => t.r === placed[0].r), sameCol = placed.every(t => t.c === placed[0].c);
    if (!sameRow && !sameCol) return { ok: false, error: 'Tiles must be in one row or column' };
    const sc = scoreMove(this.board, placed, sameRow ? 'H' : 'V');
    if (!sc.ok) return { ok: false, error: sc.error };
    const bad = sc.words.filter(w => !this.lex.hasWord(w.word)).map(w => w.word.toUpperCase());
    if (bad.length) return { ok: false, error: `Not in ${this.lex.name}: ${bad.join(', ')}`, invalid: bad };
    this.commitPlay(this.h, placed, sc);
    return { ok: true, score: sc.score };
  }

  commitPlay(p, placed, sc) {
    const rack = this.racks[p], rs = this.rackStr(p);
    this.cum[p] += sc.score;
    this.lines.push(`>${this.nick(p)}: ${rs} ${posString(sc.row, sc.col, sc.dir)} ${sc.mainWord} +${sc.score} ${this.cum[p]}`);
    for (const t of placed) { this.board.place(t.r, t.c, t.ch, t.blank); rack[t.blank ? BLANK : t.ch - 1]--; }
    this.lastPlaced = placed; this.scoreless = 0;
    this.history.push({ player: p, text: `${sc.mainWord.toUpperCase()} ${posString(sc.row, sc.col, sc.dir)}`, score: sc.score, bingo: sc.bingo });
    this.draw(p); this.endTurn(p);
  }

  exchange(p, tiles) {
    if (this.over || this.turn !== p) return { ok: false, error: 'Not your turn' };
    if (this.bag.length < 7) return { ok: false, error: 'Exchange needs at least 7 tiles in the bag' };
    const ex = new Int8Array(27);
    for (const ch of tiles.toUpperCase()) ex[ch === '?' ? BLANK : ch.charCodeAt(0) - 65]++;
    let n = 0; for (let i = 0; i < 27; i++) { if (ex[i] > this.racks[p][i] || ex[i] < 0) return { ok: false, error: 'Tiles are not in the rack' }; n += ex[i]; }
    if (!n) return { ok: false, error: 'Select tiles to exchange' };
    const rs = this.rackStr(p), exs = rackToString(ex);
    for (let i = 0; i < 27; i++) this.racks[p][i] -= ex[i];
    this.draw(p);
    for (let i = 0; i < 27; i++) for (let k = 0; k < ex[i]; k++) this.bag.push(i);
    this.shuffle(this.bag);
    this.lines.push(`>${this.nick(p)}: ${rs} -${exs} +0 ${this.cum[p]}`);
    this.history.push({ player: p, text: `Exchange ${n}`, score: 0 }); this.lastPlaced = []; this.scoreless++;
    this.endTurn(p); return { ok: true };
  }

  pass(p) {
    if (this.over || this.turn !== p) return { ok: false, error: 'Not your turn' };
    this.lines.push(`>${this.nick(p)}: ${this.rackStr(p)} - +0 ${this.cum[p]}`);
    this.history.push({ player: p, text: 'Pass', score: 0 }); this.lastPlaced = []; this.scoreless++;
    this.endTurn(p); return { ok: true };
  }

  endTurn(p) {
    const o = 1 - p;
    if (this.size(p) === 0 && this.bag.length === 0) { // went out
      const v = rackValue(this.racks[o]), orack = rackToString(this.racks[o]);
      this.cum[p] += v; this.cum[o] -= v;
      this.lines.push(`>${this.nick(p)}: (${orack}) +${v} ${this.cum[p]}`, `>${this.nick(o)}: (${orack}) -${v} ${this.cum[o]}`);
      return this.finish('out');
    }
    if (this.scoreless >= 6) { // six consecutive scoreless turns
      for (const q of [0, 1]) { const v = rackValue(this.racks[q]); this.cum[q] -= v; this.lines.push(`>${this.nick(q)}: (${rackToString(this.racks[q])}) -${v} ${this.cum[q]}`); }
      return this.finish('passes');
    }
    this.turn = o;
  }
  finish(reason) {
    this.over = true;
    this.result = { reason, scores: [...this.cum], winner: this.cum[0] === this.cum[1] ? 'tie' : (this.cum[0] > this.cum[1] ? 0 : 1) };
  }
  resign(p) {
    if (this.over) return;
    this.over = true; this.result = { reason: 'resigned', scores: [...this.cum], winner: 1 - p, resigned: p };
  }

  /** Bot picks a move by level. Never plays an invalid word. */
  botMove() {
    if (!this.botTurn()) return { ok: false, error: 'Not bot turn' };
    const p = this.b, rack = this.racks[p];
    const plays = generateMoves(this.board, rack, this.lex);
    const ranked = rankCandidates(plays, rack, this.ctx(p));
    const pl = ranked.filter(m => m.type === 'play');
    let pick = ranked[0];
    if (this.level === 'easy' && pl.length) { const lo = Math.min(pl.length - 1, 5), hi = Math.min(pl.length, 30); pick = pl[lo + Math.floor(this.rng() * (hi - lo))]; }
    else if (this.level === 'medium' && pl.length) pick = pl[Math.floor(this.rng() * Math.min(4, pl.length))];
    else if (this.level === 'strong') pick = ranked[0];
    if (pick.type === 'play') {
      const placed = movePlaced(pick); const sc = scoreMove(this.board, placed, pick.dir);
      this.commitPlay(p, placed, sc); return { ok: true };
    }
    if (pick.type === 'exchange') return this.exchange(p, pick.exchanged);
    return this.pass(p);
  }

  gcg() {
    return ['#character-encoding UTF-8', `#player1 p1 ${this.names[0]}`, `#player2 p2 ${this.names[1]}`, `#lexicon ${this.lex.name}`, `#title Human vs Bot (${this.level}) seed ${this.seed}`, ...this.lines].join('\n') + '\n';
  }

  /** Per-letter count of tiles NOT visible to `p`: bag + opponent rack (full set - board - own rack). */
  unseenFor(p) {
    const un = Array.from(TILE_COUNTS); const bc = this.board.tileCounts();
    for (let i = 0; i < 27; i++) un[i] -= bc[i] + this.racks[p][i];
    return un;
  }
  snapshot() {
    return {
      unseen: this.unseenFor(this.h),
      boardRows: this.board.toRows(), human: this.h, bot: this.b, names: this.names, turn: this.turn, over: this.over, result: this.result,
      humanRack: this.rackStr(this.h), botRackCount: this.size(this.b), bag: this.bag.length, scores: [...this.cum], history: this.history.slice(),
      lastPlaced: this.lastPlaced, gcg: this.gcg(), level: this.level, seed: this.seed,
    };
  }
}
