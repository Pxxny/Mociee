// Human vs Bot on a real board; the finished game goes to the review pipeline.
import { h, clear, download } from './dom.js';
import { createEditor } from './editor.js';
import { getSettings, toast } from './store.js';
import * as engine from './engine-client.js';
import * as db from './db.js';
import * as analyze from './analyze.js';
import { Board } from '../engine/board.js';
import { scoreMove } from '../engine/scoring.js';

const P = { st: null, setup: { level: 'medium', humanFirst: true, name: 'You' }, busy: false, msg: null, editor: null, root: null };
const pending = () => P.editor.placed();

export function mount(root) {
  P.root = root;
  if (!P.editor) P.editor = createEditor({ onChange: () => updatePreview() });
  render();
}
export function unmount() { P.root = null; }

async function start() {
  P.busy = true; P.msg = null; render();
  try {
    const set = getSettings();
    await engine.ensure(set.lexicon, (await db.getPref('leaveTable')) || null);
    const r = await engine.gameNew({ level: P.setup.level, humanFirst: P.setup.humanFirst, humanName: P.setup.name.trim() || 'You' });
    apply(r.state); P.editor.setRack(r.state.humanRack);
    await botLoop();
  } catch (e) { P.msg = { kind: 'err', text: e.message }; }
  P.busy = false; render();
}
function apply(st) {
  P.st = st;
  P.editor.setBase(Board.fromRows(st.boardRows), st.lastPlaced);
}
async function botLoop() {
  while (P.st && !P.st.over && P.st.turn === P.st.bot) {
    P.busy = true; render();
    await new Promise(r => setTimeout(r, 450));
    const r = await engine.gameBot(); apply(r.state);
  }
  P.busy = false;
  if (P.st) P.editor.setRack(P.st.humanRack);
  if (P.st?.over) toast('Game over - press "Analyze this game" to see the analysis');
}
async function act(fn) {
  if (P.busy || !P.st || P.st.over || P.st.turn !== P.st.human) return;
  P.busy = true; P.msg = null; render();
  try {
    const r = await fn();
    if (!r.ok) { P.msg = { kind: 'err', text: r.error }; P.busy = false; render(); return; }
    apply(r.state); P.editor.recall(); P.editor.setRack(r.state.humanRack);
    render(); await botLoop();
  } catch (e) { P.msg = { kind: 'err', text: e.message }; P.busy = false; }
  render();
}
const play = () => act(() => { const pl = pending(); if (!pl.length) return { ok: false, error: 'Place tiles on the board first' }; return engine.gamePlay(pl); });

function updatePreview() {
  const el = P.root?.querySelector('.pv'); if (!el || !P.st) return;
  const pl = pending(); clear(el);
  if (!pl.length) { el.append(h('span', { class: 'muted' }, 'Click a letter in the rack, then click a square on the board')); return; }
  const base = Board.fromRows(P.st.boardRows);
  const row = pl.every(t => t.r === pl[0].r), col = pl.every(t => t.c === pl[0].c);
  if (!row && !col) { el.append(h('span', { class: 'bad' }, 'Tiles must be in a single row or column')); return; }
  const sc = scoreMove(base, pl, row ? 'H' : 'V');
  if (!sc.ok) el.append(h('span', { class: 'bad' }, `Cannot play yet: ${sc.error}`));
  else el.append(h('b', {}, `+${sc.score} `), ...sc.words.map(w => h('span', { class: `chip ${w.main ? 'main' : ''}` }, `${w.word.toUpperCase()} ${w.score}`)), h('span', { class: 'muted small' }, ' (words are not checked until you press Play)'));
}

function exchangeDialog() {
  const sel = new Set(); const rack = [...P.st.humanRack];
  const dlg = h('dialog', { class: 'dlg' }); document.body.append(dlg);
  const box = h('div', { class: 'rack' });
  rack.forEach((ch, i) => { const b = h('button', { class: 'xt', 'aria-pressed': 'false', onClick: () => { sel.has(i) ? sel.delete(i) : sel.add(i); b.classList.toggle('on', sel.has(i)); b.setAttribute('aria-pressed', sel.has(i)); } }, ch === '?' ? '␣' : ch); box.append(b); });
  dlg.append(h('h3', {}, 'Exchange tiles'), h('p', { class: 'muted small' }, P.st.bag < 7 ? 'Fewer than 7 tiles in the bag - you cannot exchange' : 'Select the tiles you want to exchange'), box,
    h('div', { class: 'row gap' }, h('button', { class: 'btn primary', disabled: P.st.bag < 7, onClick: () => { const t = [...sel].map(i => rack[i]).join(''); dlg.close(); if (t) act(() => engine.gameExchange(t)); } }, 'Exchange'), h('button', { class: 'btn ghost', onClick: () => dlg.close() }, 'Cancel')));
  dlg.addEventListener('close', () => dlg.remove()); dlg.showModal();
}

function render() {
  const root = P.root; if (!root) return; clear(root);
  const st = P.st;
  if (!st) { root.append(setupView()); return; }
  const myTurn = !st.over && st.turn === st.human && !P.busy;
  P.editor.setDisabled(!myTurn);
  const pbox = (i) => h('div', { class: `pbox ${!st.over && st.turn === i ? 'turn' : ''}` }, h('div', { class: 'pname' }, st.names[i] + (i === st.human ? '' : ` · ${st.botRackCount} tiles`)), h('div', { class: 'pscore' }, String(st.scores[i])));
  const order = [st.human, st.bot];
  const status = st.over ? h('div', { class: 'alert info' }, resultText(st)) : P.busy ? h('div', { class: 'alert info' }, '🤖 The bot is thinking…') : h('div', { class: 'alert info' }, 'Your turn');
  root.append(h('div', { class: 'analyze' },
    h('div', { class: 'row between wrap gap' }, h('h2', {}, 'Play vs Bot'), h('div', { class: 'muted small' }, `Lexicon ${getSettings().lexicon} · ${st.names[st.bot]} · ${st.bag} tiles in the bag`)),
    h('div', { class: 'a-main' },
      h('div', { class: 'a-left' }, h('div', { class: 'scorebar' }, pbox(order[0]), pbox(order[1])), h('div', { class: 'board-wrap' }, P.editor.boardEl),
        h('div', { class: 'rackline' }, P.editor.rackEl, h('button', { class: 'btn sm ghost', disabled: !myTurn, onClick: () => P.editor.shuffle() }, 'Shuffle'), h('button', { class: 'btn sm ghost', disabled: !myTurn, onClick: () => P.editor.recall() }, 'Recall')),
        h('div', { class: 'pv' }),
        h('div', { class: 'controls' }, h('button', { class: 'btn primary', disabled: !myTurn, onClick: play }, 'Play'), h('button', { class: 'btn', disabled: !myTurn, onClick: exchangeDialog }, 'Exchange'),
          h('button', { class: 'btn', disabled: !myTurn, onClick: () => confirm('Pass this turn?') && act(() => engine.gamePass()) }, 'Pass'), h('button', { class: 'btn danger', disabled: st.over || P.busy, onClick: () => confirm('Resign and end the game?') && act(async () => { const r = await engine.gameResign(); return r; }) }, 'Resign'))),
      h('div', { class: 'a-right' }, h('div', { class: 'tab-body' }, status, P.msg ? h('div', { class: `alert ${P.msg.kind === 'err' ? 'err' : 'info'}` }, P.msg.text) : null,
        st.over ? overCard(st) : null,
        poolView(st),
        h('h4', {}, 'Move history'), h('ol', { class: 'hist-list' }, ...st.history.slice().reverse().map((m, i) => h('li', { class: m.player === st.human ? 'me' : 'bot' }, h('b', {}, st.names[m.player]), ` ${m.text} `, h('span', { class: 'muted' }, m.score ? `+${m.score}` : ''), m.bingo ? ' 🎯' : null))),
        h('p', { class: 'muted small' }, 'Rules: words not in the lexicon are rejected immediately (no challenges) · the game ends when a player goes out or after 6 consecutive passes/exchanges')))),
  ));
  updatePreview();
}
const resultText = (st) => { const r = st.result; const w = r.winner === 'tie' ? 'Tie' : `${st.names[r.winner]} wins`; return `Game over: ${w} (${st.scores[st.human]} - ${st.scores[st.bot]}) · ${r.reason === 'out' ? 'a player went out' : r.reason === 'passes' ? '6 consecutive passes' : 'resignation'}`; };
function overCard(st) {
  return h('div', { class: 'card' }, h('h3', {}, 'Game over'), h('p', {}, resultText(st)),
    h('div', { class: 'row gap wrap' }, h('button', { class: 'btn primary', onClick: () => { location.hash = '#/analyze'; analyze.runAnalysis(st.gcg); } }, 'Analyze this game (Professional Analysis)'),
      h('button', { class: 'btn', onClick: () => download('human-vs-bot.gcg', st.gcg, 'text/plain') }, 'Download GCG'), h('button', { class: 'btn ghost', onClick: () => { P.st = null; P.editor.setBase(new Board()); P.editor.setRack(''); render(); } }, 'New game')));
}
function setupView() {
  const S = P.setup;
  return h('div', { class: 'card input-card' }, h('h2', {}, 'Play vs Bot'), h('p', { class: 'muted' }, 'Play Scrabble on a real board against the bot (it uses the same engine as the analysis). When the game ends a GCG is created and every move is analyzed'),
    P.msg ? h('div', { class: 'alert err' }, P.msg.text) : null,
    h('div', { class: 'field' }, h('label', {}, 'Your name'), h('input', { class: 'inp', value: S.name, maxlength: 24, onInput: (e) => { S.name = e.target.value; } })),
    h('div', { class: 'field' }, h('label', {}, 'Bot level'), h('select', { class: 'inp', onChange: (e) => { S.level = e.target.value; } },
      ...[['easy', 'Easy - plays average or low-scoring words'], ['medium', 'Medium - picks at random from the top 4 by equity'], ['strong', 'Strong - always plays the highest-equity move']].map(([v, l]) => h('option', { value: v, selected: S.level === v }, l)))),
    h('div', { class: 'field' }, h('label', {}, 'Goes first'), h('select', { class: 'inp', onChange: (e) => { S.humanFirst = e.target.value === 'me'; } }, h('option', { value: 'me', selected: S.humanFirst }, 'Me'), h('option', { value: 'bot', selected: !S.humanFirst }, 'Bot'))),
    h('button', { class: 'btn primary lg', disabled: P.busy, onClick: start }, P.busy ? 'Preparing the game…' : 'Start game'));
}

function poolView(st) {
  const un = st.unseen; const total = un.reduce((a, b) => a + b, 0);
  return h('div', { class: 'pool' }, h('h4', {}, `Bag: ${st.bag} tiles left · Unseen tiles ${total} (bag + the bot rack of ${st.botRackCount})`),
    h('div', { class: 'poolgrid' }, ...un.map((n, i) => h('span', { class: `pt ${n === 0 ? 'zero' : ''}`, title: `${i === 26 ? 'Blank' : String.fromCharCode(65 + i)}: ${n}` }, i === 26 ? '␣' : String.fromCharCode(65 + i), h('sub', {}, String(n))))),
    h('p', { class: 'muted small' }, 'The bot draws from the same bag as you - every time someone plays, the bag shrinks by the number of tiles drawn to refill the rack'));
}
