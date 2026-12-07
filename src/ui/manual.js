// "Easy" analyze mode: enter the game turn by turn on a board (no GCG needed), then analyze.
import { h, clear, download, fmt } from './dom.js';
import { createEditor } from './editor.js';
import { getSettings, toast } from './store.js';
import * as engine from './engine-client.js';
import * as db from './db.js';
import { Board } from '../engine/board.js';
import { rebuildBoard, unseenCounts } from '../engine/gcg.js';
import { scoreMove, posString } from '../engine/scoring.js';
import { rackFromString } from '../engine/equity.js';

const M = { names: ['Player 1', 'Player 2'], turns: [], player: 0, rackText: '', editor: null, msg: null, pos: null, busy: false };
let rerender = () => {};

export function buildGcg() {
  const cum = [0, 0]; const lines = [];
  for (const t of M.turns) {
    cum[t.player] += t.score; const n = `p${t.player + 1}`;
    if (t.kind === 'play') lines.push(`>${n}: ${t.rack} ${t.pos} ${t.word} +${t.score} ${cum[t.player]}`);
    else if (t.kind === 'exchange') lines.push(`>${n}: ${t.rack} -${t.exchanged} +0 ${cum[t.player]}`);
    else lines.push(`>${n}: ${t.rack} - +0 ${cum[t.player]}`);
  }
  return ['#character-encoding UTF-8', `#player1 p1 ${M.names[0] || 'Player 1'}`, `#player2 p2 ${M.names[1] || 'Player 2'}`, `#lexicon ${getSettings().lexicon}`, '#title Manual entry', ...lines].join('\n') + '\n';
}
const boardNow = () => rebuildBoard(M.turns, M.turns.length);
const cumNow = () => M.turns.reduce((c, t) => { c[t.player] += t.score; return c; }, [0, 0]);
function syncEditor() { const b = boardNow(); const last = M.turns[M.turns.length - 1]; M.editor.setBase(b, last?.placed || []); }
const validRack = (txt) => {
  if (!/^[A-Z?]{1,7}$/.test(txt)) return 'The rack must be 1-7 letters, A-Z or ? (blank)';
  const un = unseenCounts(boardNow(), rackFromString(txt)); for (let i = 0; i < 27; i++) if (un[i] < 0) return `Tile ${i === 26 ? '?' : String.fromCharCode(65 + i)} exceeds the number in a Scrabble set (counting tiles already on the board)`;
  return null;
};

export function manualView(onAnalyze, doRender) {
  rerender = doRender;
  if (!M.editor) M.editor = createEditor({ onChange: () => { M.pos = null; updateLive(); } });
  syncEditor(); M.editor.setPreview([]);
  const cum = cumNow(); const n = M.turns.length;
  const rackIn = h('input', { class: 'inp rackin', value: M.rackText, maxlength: 7, placeholder: 'e.g. AEINRST (? = blank)', 'aria-label': 'Rack of the player on turn', onInput: (e) => {
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z?]/g, ''); M.rackText = e.target.value; const err = M.rackText ? validRack(M.rackText) : null; M.msg = err ? { kind: 'err', text: err } : null;
    M.editor.setRack(err ? '' : M.rackText); const m = root.querySelector('.mmsg'); m && (m.textContent = err || ''); } });
  const root = h('div', { class: 'card manual' },
    h('div', { class: 'row between wrap gap' }, h('h3', {}, `Enter the game on the board · Turn ${n + 1}`), h('span', { class: 'muted small' }, `Lexicon ${getSettings().lexicon}`)),
    h('div', { class: 'row gap wrap' }, ...[0, 1].map(i => h('input', { class: 'inp', value: M.names[i], maxlength: 24, 'aria-label': `Player ${i + 1} name`, onInput: (e) => { M.names[i] = e.target.value; } })),
      h('span', { class: 'muted small' }, `Total score ${cum[0]} - ${cum[1]}`)),
    h('div', { class: 'a-main' },
      h('div', { class: 'a-left' }, h('div', { class: 'row gap wrap' }, h('b', {}, 'Player on turn:'), ...[0, 1].map(i => h('button', { class: `btn sm ${M.player === i ? 'primary' : ''}`, onClick: () => { M.player = i; rerender(); } }, M.names[i] || `P${i + 1}`)), h('span', { class: 'muted small' }, '(switches automatically after adding a move)')),
        h('div', { class: 'row gap wrap', style: { margin: '8px 0' } }, h('label', { class: 'small' }, 'Rack before playing:'), rackIn),
        h('div', { class: 'board-wrap' }, M.editor.boardEl), h('div', { class: 'rackline' }, M.editor.rackEl, h('button', { class: 'btn sm ghost', onClick: () => M.editor.recall() }, 'Recall')),
        h('div', { class: 'pv' }), h('div', { class: 'mmsg bad' }, M.msg?.text || ''),
        h('div', { class: 'controls' }, h('button', { class: 'btn primary', disabled: M.busy, onClick: addPlay }, 'Add move'), h('button', { class: 'btn', disabled: M.busy, onClick: () => addNonPlay('pass') }, 'Pass'),
          h('button', { class: 'btn', disabled: M.busy, onClick: () => addNonPlay('exchange') }, 'Exchange'), h('input', { class: 'inp sm', id: 'exin', placeholder: 'tiles to exchange', 'aria-label': 'Letters to exchange', maxlength: 7 }),
          h('button', { class: 'btn ghost', disabled: !n, onClick: undo }, 'Undo'))),
      h('div', { class: 'a-right' }, h('div', { class: 'tab-body' },
        h('h4', {}, `Moves entered (${n})`), n ? h('ol', { class: 'hist-list' }, ...M.turns.map(t => h('li', { class: t.player === 0 ? 'me' : 'bot' }, h('b', {}, M.names[t.player]), ` ${t.kind === 'play' ? `${t.word.toUpperCase()} ${t.pos}` : t.kind === 'pass' ? 'Pass' : `Exchange ${t.exchanged}`} `, h('span', { class: 'muted' }, t.score ? `+${t.score}` : ''), h('span', { class: 'muted small' }, ` [${t.rack}]`)))) : h('p', { class: 'muted' }, 'No moves yet - enter the rack, place tiles on the board, then press "Add move"'),
        h('div', { class: 'row gap wrap' }, h('button', { class: 'btn primary', disabled: !n || M.busy, onClick: () => onAnalyze(buildGcg()) }, `Analyze game (${n} turns)`), h('button', { class: 'btn', disabled: !n, onClick: () => download('manual-game.gcg', buildGcg(), 'text/plain') }, 'Export GCG'),
          h('button', { class: 'btn ghost', disabled: !n, onClick: () => { if (confirm('Clear all moves?')) { M.turns = []; M.player = 0; M.rackText = ''; M.pos = null; rerender(); } } }, 'Clear all')),
        h('h4', {}, 'Find the best move for the current position'), h('p', { class: 'muted small' }, 'Uses the board entered so far + the rack on the left (Static Equity)'),
        h('button', { class: 'btn', disabled: M.busy, onClick: findBest }, 'Find best moves'), posView()))));
  setTimeout(updateLive, 0);
  return root;

  function posView() {
    if (!M.pos) return h('div');
    const r = M.pos;
    return h('div', {}, r.tileWarning ? h('div', { class: 'alert warn' }, r.tileWarning) : null, h('p', { class: 'muted small' }, `Static Evaluation · ${r.legalPlays} legal plays · bag ≈ ${r.bag} · ${r.leaveModel}`),
      h('table', { class: 'alts' }, h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Move'), h('th', {}, 'Score'), h('th', {}, 'Leave'), h('th', {}, 'Static Eq'))),
        h('tbody', {}, ...r.top.map((m, i) => h('tr', { tabindex: 0, onClick: () => M.editor.setPreview(m.placed || []) }, h('td', {}, i + 1), h('td', { class: 'mv' }, m.type === 'play' ? [h('b', {}, m.word), h('span', { class: 'muted small' }, ` ${m.pos}`)] : m.word), h('td', {}, m.score), h('td', { class: 'muted' }, m.leave || '–'), h('td', {}, fmt(m.equity)))))));
  }
}

function updateLive() {
  const el = document.querySelector('.manual .pv'); if (!el || !M.editor) return;
  const pl = M.editor.placed(); clear(el);
  if (!pl.length) { el.append(h('span', { class: 'muted' }, 'Click a letter in the rack, then click a square on the board (blank: you choose the letter)')); return; }
  const row = pl.every(t => t.r === pl[0].r), col = pl.every(t => t.c === pl[0].c);
  if (!row && !col) { el.append(h('span', { class: 'bad' }, 'Tiles must be in a single row or column')); return; }
  const sc = scoreMove(boardNow(), pl, row ? 'H' : 'V');
  if (!sc.ok) el.append(h('span', { class: 'bad' }, `Not valid yet: ${sc.error}`));
  else el.append(h('b', {}, `+${sc.score} `), ...sc.words.map(w => h('span', { class: `chip ${w.main ? 'main' : ''}` }, `${w.word.toUpperCase()} ${w.score}`)));
}
const fail = (text) => { M.msg = { kind: 'err', text }; const m = document.querySelector('.mmsg'); if (m) m.textContent = text; toast(text, 'error'); };
async function addPlay() {
  const err = validRack(M.rackText); if (err) return fail(err);
  const pl = M.editor.placed(); if (!pl.length) return fail('Place tiles on the board first');
  const need = new Int8Array(27), have = rackFromString(M.rackText);
  for (const t of pl) need[t.blank ? 26 : t.ch - 1]++;
  for (let i = 0; i < 27; i++) if (need[i] > have[i]) return fail('Some tiles are not in the rack');
  const dir = pl.every(t => t.r === pl[0].r) ? 'H' : pl.every(t => t.c === pl[0].c) ? 'V' : null; if (!dir) return fail('Tiles must be in a single row or column');
  const sc = scoreMove(boardNow(), pl, dir); if (!sc.ok) return fail(sc.error);
  M.busy = true;
  try {
    await engine.ensure(getSettings().lexicon, (await db.getPref('leaveTable')) || null);
    const r = await engine.checkWords(sc.words.map(w => w.word.toUpperCase()));
    if (r.invalid.length && !confirm(`These words are not in ${r.lexicon}: ${r.invalid.join(', ')}\nAdd the move anyway? (the analysis will flag these words)`)) { M.busy = false; return; }
  } catch (e) { toast(`Could not check words (${e.message}) - adding the move unchecked`, 'error'); }
  M.busy = false;
  M.turns.push({ player: M.player, rack: M.rackText, kind: 'play', placed: pl, word: sc.mainWord, pos: posString(sc.row, sc.col, sc.dir), score: sc.score, phony: false });
  next();
}
function addNonPlay(kind) {
  const err = validRack(M.rackText); if (err) return fail(err);
  let ex = '';
  if (kind === 'exchange') { ex = (document.getElementById('exin')?.value || '').toUpperCase().replace(/[^A-Z?]/g, ''); if (!ex) return fail('Enter the letters to exchange'); const need = rackFromString(ex), have = rackFromString(M.rackText); for (let i = 0; i < 27; i++) if (need[i] > have[i]) return fail('Exchange tiles that are not in the rack'); }
  M.turns.push({ player: M.player, rack: M.rackText, kind, placed: [], word: null, exchanged: ex, score: 0, phony: false });
  next();
}
function next() { M.player = 1 - M.player; M.rackText = ''; M.msg = null; M.pos = null; M.editor.setRack(''); rerender(); }
function undo() { const t = M.turns.pop(); if (t) { M.player = t.player; M.rackText = t.rack; M.editor.setRack(t.rack); } M.pos = null; rerender(); }
async function findBest() {
  const err = validRack(M.rackText); if (err) return fail(err);
  M.busy = true;
  try { await engine.ensure(getSettings().lexicon, (await db.getPref('leaveTable')) || null); M.pos = await engine.position(boardNow().toRows(), M.rackText, 10); }
  catch (e) { fail(e.message); }
  M.busy = false; rerender();
}
