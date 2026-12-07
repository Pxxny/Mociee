// GCG parsing + board-state replay with per-turn validation.
import { SIZE, TILE_COUNTS } from './constants.js';
import { Board } from './board.js';
import { scoreMove, parsePos, posString } from './scoring.js';

const RACK_RE = /^[A-Za-z?]*$/;

/** Pure syntax pass. Never throws; problems are collected in `errors`. */
export function parseGcg(text) {
  const out = { players: [], pragmas: {}, events: [], errors: [] };
  const lines = text.replace(/^﻿/, '').replace(/[«»]/g, '').split(/\r?\n/);
  lines.forEach((raw, ln) => {
    let line = raw.trim(); if (!line) return;
    if (line.startsWith('#')) {
      const m = /^#(\S+)\s*(.*)$/.exec(line); if (!m) return;
      const key = m[1].toLowerCase(), val = m[2].trim();
      const pm = /^player([12])$/.exec(key);
      if (pm) { const mm = /^(\S+)\s*(.*)$/.exec(val); if (mm) out.players[+pm[1] - 1] = { nick: mm[1], name: mm[2] || mm[1] }; }
      else out.pragmas[key] = val;
      return;
    }
    line = line.replace(/^>/, '');
    const m = /^([^:\s]+):\s+(.+)$/.exec(line);
    if (!m) { out.errors.push({ line: ln + 1, message: `Unrecognised line: "${raw.trim()}"` }); return; }
    const nick = m[1]; const toks = m[2].trim().split(/\s+/);
    if (toks.length < 3) { out.errors.push({ line: ln + 1, message: `Too few fields: "${raw.trim()}"` }); return; }
    const cumTok = toks.pop(), scoreTok = toks.pop();
    if (!/^-?\d+$/.test(cumTok) || !/^[+-]?\d+$/.test(scoreTok)) { out.errors.push({ line: ln + 1, message: `Bad score fields: "${raw.trim()}"` }); return; }
    let rack = null;
    if (toks.length && RACK_RE.test(toks[0]) && !/^(challenge|time)$/i.test(toks[0]) && toks.length >= 2) rack = toks.shift().toUpperCase();
    const mv = toks.join(' ');
    const ev = { line: ln + 1, nick, rack, score: parseInt(scoreTok, 10), cum: parseInt(cumTok, 10), raw: raw.trim() };
    let mm;
    if (mv === '--') ev.kind = 'lostChallenge';
    else if (mv === '-') ev.kind = 'pass';
    else if ((mm = /^-([A-Za-z?]+)$/.exec(mv))) { ev.kind = 'exchange'; ev.exchanged = mm[1].toUpperCase(); }
    else if ((mm = /^-(\d+)$/.exec(mv))) { ev.kind = 'exchange'; ev.exchangedCount = +mm[1]; }
    else if (/^\(challenge\)$/i.test(mv)) ev.kind = 'challengeBonus';
    else if (/^\(time\)$/i.test(mv)) ev.kind = 'timePenalty';
    else if (/^\([A-Za-z?]*\)$/.test(mv)) { ev.kind = 'endRack'; ev.endRack = mv.slice(1, -1).toUpperCase(); }
    else if (/^\(.*\)$/.test(mv)) ev.kind = 'adjustment';
    else {
      const p = mv.split(/\s+/);
      if (p.length === 2 && parsePos(p[0])) { ev.kind = 'play'; ev.pos = p[0]; ev.wordTok = p[1]; }
      else { out.errors.push({ line: ln + 1, message: `Unrecognised move "${mv}"` }); return; }
    }
    out.events.push(ev);
  });
  return out;
}

function tokenizeWord(tok) {
  const res = []; let inParen = false;
  for (const ch of tok) {
    if (ch === '(') { inParen = true; continue; }
    if (ch === ')') { inParen = false; continue; }
    if (ch === '.') { res.push({ ch: null, through: true }); continue; }
    if (!/[A-Za-z]/.test(ch)) throw new Error(`Invalid character "${ch}" in word "${tok}"`);
    res.push({ ch, through: inParen });
  }
  return res;
}

/**
 * Replays a parsed GCG, validating each turn. Returns
 * { players, turns, adjustments, warnings, errors, stoppedAt, finalScores, states }.
 * states[i] = Board BEFORE turn i (not serialisable; used by the analyzer).
 */
export function replayGame(parsed, lex = null) {
  const players = parsed.players.slice(0, 2).map(p => ({ ...p }));
  const warnings = parsed.errors.map(e => ({ turn: null, line: e.line, message: e.message }));
  const errors = [];
  const turns = [], adjustments = [], states = [];
  let board = new Board();
  const cum = [0, 0];
  const pidx = (nick) => {
    let i = players.findIndex(p => p && p.nick === nick);
    if (i < 0) { if (players.length < 2) { players.push({ nick, name: nick }); i = players.length - 1; } else return -1; }
    return i;
  };
  let stoppedAt = null;
  for (const ev of parsed.events) {
    if (stoppedAt !== null) break;
    const p = pidx(ev.nick);
    if (p < 0) { errors.push({ line: ev.line, message: `Unknown player "${ev.nick}"` }); continue; }
    cum[p] = ev.cum;
    const base = { idx: turns.length, player: p, nick: ev.nick, rack: ev.rack, line: ev.line };
    if (ev.kind === 'play') {
      const pos = parsePos(ev.pos);
      let toks;
      try { toks = tokenizeWord(ev.wordTok); } catch (e) { errors.push({ line: ev.line, message: e.message }); stoppedAt = turns.length; break; }
      const dr = pos.dir === 'V' ? 1 : 0, dc = pos.dir === 'H' ? 1 : 0;
      const placed = []; let word = ''; let bad = null;
      toks.forEach((t, i) => {
        if (bad) return;
        const r = pos.row + dr * i, c = pos.col + dc * i;
        if (r >= SIZE || c >= SIZE) { bad = `word runs off the board at ${ev.pos}`; return; }
        if (!board.isEmpty(r, c)) {
          const bch = board.ch(r, c);
          if (t.ch && t.ch.toUpperCase() !== bch.toUpperCase()) bad = `letter ${t.ch} conflicts with ${bch} already on the board (${posString(r, c, 'H')})`;
          word += bch;
        } else {
          if (t.through || !t.ch) { bad = `through-tile marker on an empty square at ${ev.pos}`; return; }
          placed.push({ r, c, ch: t.ch.toUpperCase().charCodeAt(0) - 64, blank: t.ch !== t.ch.toUpperCase() });
          word += t.ch;
        }
      });
      if (bad) { errors.push({ line: ev.line, message: bad }); stoppedAt = turns.length; break; }
      const sc = scoreMove(board, placed, pos.dir);
      const turn = { ...base, kind: 'play', pos: ev.pos, dir: pos.dir, row: pos.row, col: pos.col, word, placed, score: ev.score, cum: [...cum], phony: false, warnings: [] };
      if (!sc.ok) { errors.push({ line: ev.line, message: `Illegal play ${ev.pos} ${ev.wordTok}: ${sc.error}` }); stoppedAt = turns.length; break; }
      turn.engineScore = sc.score; turn.words = sc.words.map(w => ({ word: w.word, score: w.score, main: w.main, r: w.r, c: w.c, dir: w.dir })); turn.bingo = sc.bingo;
      if (sc.score !== ev.score) turn.warnings.push(`Score mismatch: GCG says ${ev.score}, rules give ${sc.score}`);
      if (ev.rack) { // rack check
        const need = new Int8Array(27); for (const t of placed) need[t.blank ? 26 : t.ch - 1]++;
        const have = new Int8Array(27); for (const ch of ev.rack) have[ch === '?' ? 26 : ch.charCodeAt(0) - 65]++;
        let miss = '';
        for (let i = 0; i < 27; i++) if (need[i] > have[i]) miss += i === 26 ? '?' : String.fromCharCode(65 + i);
        if (miss) turn.warnings.push(`Rack ${ev.rack} does not contain tiles used (${miss})`);
      } else turn.warnings.push('Rack not given for this turn: cannot analyse alternatives');
      if (lex) {
        const bad = sc.words.filter(w => !lex.hasWord(w.word)).map(w => w.word.toUpperCase());
        if (bad.length) { turn.invalidWords = bad; turn.warnings.push(`Not in ${lex.name}: ${bad.join(', ')}`); }
      }
      states.push(board.clone());
      for (const t of placed) board.place(t.r, t.c, t.ch, t.blank);
      turns.push(turn);
    } else if (ev.kind === 'exchange' || ev.kind === 'pass') {
      states.push(board.clone());
      turns.push({ ...base, kind: ev.kind, exchanged: ev.exchanged || null, exchangedCount: ev.exchanged ? ev.exchanged.length : (ev.exchangedCount ?? 0), score: 0, cum: [...cum], warnings: [], placed: [], phony: false });
    } else if (ev.kind === 'lostChallenge') {
      const prev = turns[turns.length - 1];
      if (prev && prev.kind === 'play' && prev.player === p && !prev.phony) {
        prev.phony = true; prev.cum = [...cum];
        for (const t of prev.placed) board.remove(t.r, t.c);
      } else warnings.push({ turn: null, line: ev.line, message: 'Lost-challenge line without a preceding play by the same player' });
    } else {
      adjustments.push({ player: p, kind: ev.kind, value: ev.score, line: ev.line, afterTurn: turns.length - 1, endRack: ev.endRack });
      if (turns.length) turns[turns.length - 1].cum = [...cum];
    }
  }
  // players that never appeared
  const finalScores = [...cum];
  return { players, pragmas: parsed.pragmas, turns, adjustments, warnings, errors, stoppedAt, finalScores, states, finalBoard: board };
}

/** Rebuild the board before turn `upTo` from serialised turns (phony turns are skipped). */
export function rebuildBoard(turns, upTo) {
  const b = new Board();
  for (let i = 0; i < upTo && i < turns.length; i++) {
    const t = turns[i]; if (t.kind !== 'play' || t.phony) continue;
    for (const p of t.placed) b.place(p.r, p.c, p.ch, p.blank);
  }
  return b;
}

/** Unseen tile counts from a mover's perspective: full distribution - board - own rack. */
export function unseenCounts(board, rackCounts) {
  const un = Int16Array.from(TILE_COUNTS); const bc = board.tileCounts();
  for (let i = 0; i < 27; i++) un[i] -= bc[i] + rackCounts[i];
  return un;
}
