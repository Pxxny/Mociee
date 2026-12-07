// Game review: replays a GCG and evaluates every turn with the engine.
import { DEFAULT_SETTINGS, ENGINE_VERSION, CLASSES, BLANK } from './constants.js';
import { parseGcg, replayGame, unseenCounts } from './gcg.js';
import { Board } from './board.js';
import { generateMoves, movePlaced } from './movegen.js';
import { rankCandidates, equityOfPlay, rackFromString, subtractUsed } from './equity.js';
import { LeaveModel, rackValue, leaveKey } from './leave.js';
import { scoreMove, posString } from './scoring.js';
import { simulate } from './sim.js';
import { solveEndgame } from './endgame.js';

export function classify(loss, th) {
  if (loss <= th.best) return 'Best';
  if (loss <= th.excellent) return 'Excellent';
  if (loss <= th.good) return 'Good';
  if (loss <= th.inaccuracy) return 'Inaccuracy';
  if (loss <= th.mistake) return 'Mistake';
  return 'Blunder';
}
export const moveAccuracy = (loss, tau) => 100 * Math.exp(-Math.max(0, loss) / tau);

const r1 = (x) => (x === null || x === undefined ? null : Math.round(x * 100) / 100);

export function describe(board, m, withCross = false) {
  const d = { type: m.type, score: m.score, used: m.used, leave: m.leave, leaveValue: r1(m.leaveValue), adj: r1(m.adj), equity: r1(m.equity), nTiles: m.nTiles };
  if (m.simMean !== undefined) { d.simEquity = r1(m.simMean); d.simSE = r1(m.simSE); d.simN = m.simN; d.winPct = m.winPct === null ? null : r1(m.winPct * 100); }
  if (m.egValue !== undefined) { d.endgameValue = r1(m.egValue); d.endgameExact = m.egExact; }
  if (m.type === 'play') {
    Object.assign(d, { word: m.word, row: m.row, col: m.col, dir: m.dir, pos: posString(m.row, m.col, m.dir), bingo: m.bingo });
    d.placed = movePlaced(m);
    if (withCross) {
      const sc = scoreMove(board, d.placed, m.dir);
      d.scoreCheck = sc.ok && sc.score === m.score;
      if (sc.ok) d.words = sc.words.map(w => ({ word: w.word, score: w.score, main: w.main, r: w.r, c: w.c, dir: w.dir }));
    }
  } else if (m.type === 'exchange') { d.word = `Exchange ${m.exchanged}`; d.exchanged = m.exchanged; }
  else if (m.type === 'phony') { d.word = m.word; d.pos = m.pos; }
  else d.word = 'Pass';
  return d;
}

function actualAsMove(turn, rack) {
  if (turn.kind === 'play') {
    const used = turn.placed.map(t => (t.blank ? '?' : String.fromCharCode(64 + t.ch))).sort().join('');
    let pmask = 0;
    for (const t of turn.placed) pmask |= 1 << (turn.dir === 'H' ? t.c - turn.col : t.r - turn.row);
    const m = { type: 'play', dir: turn.dir, row: turn.row, col: turn.col, word: turn.word, pmask, score: turn.engineScore ?? turn.score, used, nTiles: turn.placed.length, bingo: turn.placed.length === 7 };
    if (turn.phony) return { ...m, type: 'phony-play' };
    return m;
  }
  if (turn.kind === 'exchange') return { type: 'exchange', score: 0, used: turn.exchanged, exchanged: turn.exchanged, nTiles: turn.exchanged.length };
  return { type: 'pass', score: 0, used: '', nTiles: 0 };
}

const tick = () => new Promise(r => setTimeout(r, 0));

export async function analyzeGame(gcgText, lex, opts = {}) {
  const settings = { ...DEFAULT_SETTINGS, ...(opts.settings || {}), thresholds: { ...DEFAULT_SETTINGS.thresholds, ...((opts.settings || {}).thresholds || {}) } };
  const leave = opts.leave || new LeaveModel();
  const onProgress = opts.onProgress || (() => {}), onStage = opts.onStage || (() => {}), shouldCancel = opts.shouldCancel || (() => false);
  const parsed = parseGcg(gcgText);
  const rep = replayGame(parsed, lex);
  const warnings = rep.warnings.map(w => w.message);
  const unsupported = [];
  const pragLex = (rep.pragmas.lexicon || '').toUpperCase();
  if (pragLex && !lex.name.toUpperCase().startsWith(pragLex.replace(/\d+$/, '')) && pragLex !== lex.name.toUpperCase())
    warnings.push(`GCG declares lexicon ${pragLex} but analysis uses ${lex.name}; results for words that differ may be wrong.`);
  if (rep.stoppedAt !== null) unsupported.push(`Replay stopped at turn ${rep.stoppedAt + 1}: ${rep.errors.map(e => `line ${e.line}: ${e.message}`).join('; ')}. Later turns cannot be analysed.`);
  else for (const e of rep.errors) warnings.push(`line ${e.line}: ${e.message}`);

  const sim = settings.evaluationMode === 'simulation';
  const total = rep.turns.length;
  const turnsOut = [];
  let complete = true;
  for (let i = 0; i < total; i++) {
    if (shouldCancel()) { complete = false; break; }
    const t = rep.turns[i];
    const out = {
      idx: t.idx, player: t.player, nick: t.nick, rack: t.rack, kind: t.kind, pos: t.pos || null, dir: t.dir || null, row: t.row ?? null, col: t.col ?? null,
      word: t.word || null, placed: t.placed, score: t.score, engineScore: t.engineScore ?? null, cum: t.cum, phony: t.phony, bingo: !!t.bingo,
      words: t.words || [], exchanged: t.exchanged || null, warnings: t.warnings.slice(), analysis: null,
    };
    turnsOut.push(out);
    onStage({ idx: i, total, step: 'start', kind: t.kind, word: t.word, pos: t.pos, score: t.score, rack: t.rack, player: t.player, phony: t.phony });
    out.analysis = await analyzeTurn(rep, i, t, lex, leave, settings, sim, shouldCancel, (st) => onStage({ idx: i, total, ...st }));
    onProgress({ done: i + 1, total, turn: out });
    await tick();
  }
  const result = {
    version: 1, engineVersion: ENGINE_VERSION, engineImpl: 'js', createdAt: new Date().toISOString(), complete,
    lexicon: lex.name, lexiconSize: lex.size, leaveModel: leave.description, leaveSource: leave.source,
    mode: settings.evaluationMode, settings: { ...settings },
    meta: { players: rep.players, title: rep.pragmas.title || '', description: rep.pragmas.description || '', date: rep.pragmas.date || '', finalScores: rep.finalScores },
    adjustments: rep.adjustments, warnings, unsupported, turns: turnsOut,
  };
  result.summary = summarize(result);
  return result;
}

async function analyzeTurn(rep, i, t, lex, leave, S, sim, shouldCancel, stage = () => {}) {
  const skip = (reason) => ({ status: 'skipped', reason });
  if (!t.rack) return skip('No rack in GCG for this turn');
  if (t.kind === 'exchange' && !t.exchanged) return skip('Exchange does not list tiles (only a count); leave cannot be evaluated');
  const rack = rackFromString(t.rack);
  let nr = 0; for (let k = 0; k < 27; k++) nr += rack[k];
  if (nr > 7 || nr === 0) return skip(`Rack "${t.rack}" is not a legal rack size`);
  const board = rep.states[i];
  const un = unseenCounts(board, rack);
  let neg = false; for (let k = 0; k < 27; k++) if (un[k] < 0) { neg = true; un[k] = 0; }
  let unseenTotal = 0; for (let k = 0; k < 27; k++) unseenTotal += un[k];
  const bag = Math.max(0, unseenTotal - 7);
  const ctx = { leave, bag, oppRackValue: bag === 0 ? rackValue(un) : 0 };
  const flags = [];
  if (neg) flags.push('Tile accounting inconsistent (more tiles seen than exist); unseen pool clamped');

  stage({ step: 'unseen', bag, unseen: unseenTotal });
  stage({ step: 'movegen', rack: t.rack });
  const plays = generateMoves(board, rack, lex);
  stage({ step: 'ranking', count: plays.length });
  const ranked = rankCandidates(plays, rack, ctx);
  stage({ step: 'ranked', count: plays.length, best: ranked[0].type === 'play' ? ranked[0].word : ranked[0].type, bestScore: ranked[0].score, bestEquity: Math.round(ranked[0].equity * 10) / 10 });

  // actual move
  let am = actualAsMove(t, rack);
  let actualEq;
  if (am.type === 'phony-play') { // challenged off: tiles return, no score, turn lost
    actualEq = { type: 'phony', word: t.word, pos: t.pos, score: 0, used: '', nTiles: 0, leave: t.rack, leaveValue: 0, adj: 0, equity: 0 };
    const e = equityOfPlay({ type: 'pass', score: 0, used: '', nTiles: 0 }, rack, ctx);
    actualEq.leaveValue = e.leaveValue; actualEq.adj = e.adj; actualEq.equity = e.equity; actualEq.leave = e.leave;
    flags.push('Play was challenged off (phony): treated as a lost turn');
  } else if (am.type === 'pass') {
    actualEq = ranked.find(m => m.type === 'pass');
  } else {
    actualEq = equityOfPlay(am, rack, ctx);
    if (!actualEq) return skip('Rack does not contain the tiles played');
    if (am.type === 'exchange') {
      if (bag < 7) flags.push('Exchange played with fewer than 7 tiles in the bag (illegal in standard rules)');
      actualEq = { ...actualEq, equity: actualEq.leaveValue };
    }
  }
  if (t.invalidWords && t.invalidWords.length) flags.push(`Word(s) not in ${lex.name}: ${t.invalidWords.join(', ')}`);

  let method = 'static';
  let candidates = ranked;
  let lossBase = (m) => m.equity;
  let bestC = ranked[0], actualC = actualEq, winActual = null, winBest = null;

  if (sim && bag > 0) {
    method = 'simulation';
    const N = S.topCandidates;
    const cands = ranked.slice(0, N).map(m => ({ ...m }));
    let ai = cands.findIndex(m => m.type === actualEq.type && m.type === 'play' && m.word === actualEq.word && m.row === actualEq.row && m.col === actualEq.col && m.dir === actualEq.dir);
    if (ai < 0 && am.type === 'pass') ai = cands.findIndex(m => m.type === 'pass');
    if (ai < 0 && am.type === 'exchange') ai = cands.findIndex(m => m.type === 'exchange' && m.used === actualEq.used);
    if (ai < 0) { cands.push({ ...actualEq }); ai = cands.length - 1; }
    const prevCum = i > 0 ? rep.turns[i - 1].cum : [0, 0];
    const leadBefore = t.player === 0 ? prevCum[0] - prevCum[1] : prevCum[1] - prevCum[0];
    const simCands = cands.map(c => (c.type === 'phony' ? { ...c, type: 'pass' } : c));
    stage({ step: 'sim', trial: 0, trials: S.simulationCount, candidates: simCands.length, plies: S.analysisDepth });
    const res = await simulate({ onTick: (k, n, active) => stage({ step: 'sim', trial: k, trials: n, candidates: simCands.length, active, plies: S.analysisDepth }), board, rack, unseen: un, candidates: simCands, lex, leave, iterations: S.simulationCount, plies: S.analysisDepth, lead: leadBefore, seed: S.seed + i, protect: new Set([ai]), shouldCancel, yieldFn: tick });
    res.forEach((r, k) => { cands[k].simMean = r.mean; cands[k].simSE = r.se; cands[k].simN = r.n; cands[k].winPct = r.winPct; cands[k].pruned = r.pruned; });
    const valid = cands.filter(c => c.simMean !== null && c.simMean !== undefined);
    valid.sort((a, b) => b.simMean - a.simMean);
    bestC = valid[0]; actualC = cands[ai]; candidates = valid;
    lossBase = (m) => m.simMean;
    winActual = actualC.winPct === null || actualC.winPct === undefined ? null : actualC.winPct * 100; winBest = bestC.winPct == null ? null : bestC.winPct * 100;
    if (actualC.simN < 10) flags.push('Few simulation trials for the played move (analysis cancelled early?)');
  } else if (sim && bag === 0 && unseenTotal > 0) {
    method = 'endgame';
    const topN = ranked.filter(m => m.type === 'play').sort((a, b) => b.score - a.score).slice(0, S.topCandidates);
    const cands = [...topN.map(m => ({ ...m }))];
    cands.push({ ...ranked.find(m => m.type === 'pass') });
    let ai = cands.findIndex(m => actualEq.type === 'play' && m.type === 'play' && m.word === actualEq.word && m.row === actualEq.row && m.col === actualEq.col && m.dir === actualEq.dir);
    if (am.type === 'pass' || actualEq.type === 'phony') ai = cands.findIndex(m => m.type === 'pass');
    if (ai < 0) { cands.push({ ...actualEq }); ai = cands.length - 1; }
    stage({ step: 'endgame', candidates: cands.length, depth: S.endgameDepth });
    const sr = solveEndgame({ board, myRack: rack, oppRack: un, lex, roots: cands.map(c => (c.type === 'phony' ? { ...c, type: 'pass', used: '' } : c)), depth: S.endgameDepth, breadth: S.endgameBreadth });
    sr.forEach((r, k) => { cands[k].egValue = r.value; cands[k].egExact = r.exact; cands[k].simMean = r.value; cands[k].simSE = null; cands[k].simN = 1; });
    const valid = cands.filter(c => c.egValue !== null && c.egValue !== undefined);
    valid.sort((a, b) => b.egValue - a.egValue);
    bestC = valid[0]; actualC = cands[ai]; candidates = valid; lossBase = (m) => m.egValue;
    const leadBefore = (i > 0 ? (t.player === 0 ? rep.turns[i - 1].cum[0] - rep.turns[i - 1].cum[1] : rep.turns[i - 1].cum[1] - rep.turns[i - 1].cum[0]) : 0);
    const wp = (m) => { const f = leadBefore + m.egValue; return f > 0 ? 100 : f < 0 ? 0 : 50; };
    winActual = wp(actualC); winBest = wp(bestC);
    candidates.forEach(c => { c.winPct = wp(c) / 100; });
    flags.push(`Endgame search depth ${S.endgameDepth}, breadth ${S.endgameBreadth}: ${valid.every(c => c.egExact) ? 'exact' : 'depth/node limited (approximate)'}`);
  }

  stage({ step: 'classify' });
  const bestVal = lossBase(bestC), actVal = lossBase(actualC);
  let loss = bestVal - actVal;
  if (loss < 0) { if (loss < -0.05 && method === 'static') flags.push('Played move scores above the engine best (lexicon difference or engine limitation)'); loss = 0; }
  const cls = classify(loss, S.thresholds);
  const rank = 1 + candidates.filter(c => lossBase(c) > actVal + 1e-9).length;

  const top = candidates.slice(0, 5).map(m => describe(board, m, true));
  const actualD = describe(board, actualC, true); actualD.rank = rank;
  if (t.kind === 'play') { actualD.words = (t.words || []); }
  const bestD = describe(board, bestC, true);
  let bingoMissed = false;
  const bestBingo = ranked.find(m => m.type === 'play' && m.bingo);
  if (bestBingo && !(t.kind === 'play' && t.bingo)) bingoMissed = true;
  const bestBingoD = bestBingo ? describe(board, bestBingo, false) : null;
  return {
    status: 'done', method, bag, unseen: unseenTotal, legalPlays: plays.length,
    actual: actualD, best: bestD, top, loss: r1(loss), classification: cls, accuracy: r1(moveAccuracy(loss, S.accuracyTau)),
    winPct: winActual === null ? null : r1(winActual), bestWinPct: winBest === null ? null : r1(winBest), rank, flags,
    bingoMissed, bestBingo: bingoMissed ? bestBingoD : null, isBest: cls === 'Best',
    unseenCounts: Array.from(un),
  };
}

export function summarize(res) {
  const sum = { players: [0, 1].map(() => ({ moves: 0, counts: Object.fromEntries(CLASSES.map(c => [c, 0])), totalLoss: 0, accSum: 0, winSum: 0, winN: 0, bingos: 0, phonies: 0, playedWords: [], missedBingos: [], bigMisses: [] })), moments: [], skipped: 0 };
  const th = res.settings.thresholds;
  let lastSign = 0;
  for (const t of res.turns) {
    const P = sum.players[t.player]; if (!P) continue;
    if (t.bingo && !t.phony) P.bingos++;
    if (t.phony) P.phonies++;
    if (t.kind === 'play' && !t.phony) P.playedWords.push({ word: t.word, score: t.score, turn: t.idx, len: t.word.length, bingo: t.bingo, pos: t.pos });
    const a = t.analysis;
    if (t.cum) { const d = t.cum[0] - t.cum[1]; const sg = Math.sign(d); if (sg && lastSign && sg !== lastSign) sum.moments.push({ turn: t.idx, type: 'lead-change', text: `Lead changes to ${res.meta.players[sg > 0 ? 0 : 1]?.name || 'player'} (${Math.abs(d)} pts)` }); if (sg) lastSign = sg; }
    if (!a || a.status !== 'done') { sum.skipped++; continue; }
    P.moves++; P.counts[a.classification]++; P.totalLoss += a.loss; P.accSum += a.accuracy;
    if (a.winPct !== null) { P.winSum += a.winPct; P.winN++; }
    if (a.classification === 'Blunder') sum.moments.push({ turn: t.idx, type: 'blunder', text: `Blunder by ${res.meta.players[t.player]?.name}: ${a.actual.word} vs ${a.best.word} (-${a.loss})` });
    if (a.bingoMissed) P.missedBingos.push({ turn: t.idx, word: a.bestBingo.word, score: a.bestBingo.score, pos: a.bestBingo.pos, played: a.actual.word, playedScore: a.actual.score });
    if (a.best.type === 'play' && !a.best.bingo && a.best.score - a.actual.score >= 20) P.bigMisses.push({ turn: t.idx, word: a.best.word, score: a.best.score, pos: a.best.pos, played: a.actual.word, playedScore: a.actual.score });
    if (t.bingo) sum.moments.push({ turn: t.idx, type: 'bingo', text: `Bingo ${t.word} (+${t.score}) by ${res.meta.players[t.player]?.name}` });
    if (a.bag === 0 && !sum.endgameStart && sum.endgameStart !== 0) { sum.endgameStart = t.idx; sum.moments.push({ turn: t.idx, type: 'endgame', text: 'Bag is empty: endgame begins' }); }
  }
  sum.moments.sort((a, b) => a.turn - b.turn);
  sum.final = sum.players.map((P, i) => ({
    moves: P.moves, accuracy: P.moves ? r1(P.accSum / P.moves) : null, avgLoss: P.moves ? r1(P.totalLoss / P.moves) : null,
    avgWinPct: P.winN ? r1(P.winSum / P.winN) : null, mistakes: P.counts.Mistake, blunders: P.counts.Blunder, counts: P.counts,
    score: res.meta.finalScores[i], bingos: P.bingos, phonies: P.phonies,
  }));
  return sum;
}

/** Static best-move search for a single position (used by the manual-entry mode). */
export function analyzePosition(boardRows, rackStr, lex, leave, topN = 10) {
  const board = Board.fromRows(boardRows);
  const rack = rackFromString(rackStr);
  let n = 0; for (let i = 0; i < 27; i++) n += rack[i];
  if (n < 1 || n > 7) throw new Error('Rack must have 1-7 tiles');
  const un = unseenCounts(board, rack);
  const over = []; for (let i = 0; i < 27; i++) if (un[i] < 0) { over.push(i === 26 ? '?' : String.fromCharCode(65 + i)); un[i] = 0; }
  let unseen = 0; for (let i = 0; i < 27; i++) unseen += un[i];
  const bag = Math.max(0, unseen - 7);
  const ctx = { leave, bag, oppRackValue: bag === 0 ? rackValue(un) : 0 };
  const plays = generateMoves(board, rack, lex);
  const ranked = rankCandidates(plays, rack, ctx);
  return { bag, unseen, legalPlays: plays.length, tileWarning: over.length ? `More ${over.join(',')} tiles than exist in the set` : null, top: ranked.slice(0, topN).map(m => describe(board, m, true)), method: 'static', leaveModel: leave.description };
}
