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
  if (P.st?.over) toast('จบเกมแล้ว - กด "วิเคราะห์เกมนี้" เพื่อดู Analysis');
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
const play = () => act(() => { const pl = pending(); if (!pl.length) return { ok: false, error: 'วางตัวอักษรบนกระดานก่อน' }; return engine.gamePlay(pl); });

function updatePreview() {
  const el = P.root?.querySelector('.pv'); if (!el || !P.st) return;
  const pl = pending(); clear(el);
  if (!pl.length) { el.append(h('span', { class: 'muted' }, 'คลิกตัวอักษรใน Rack แล้วคลิกช่องบนกระดาน')); return; }
  const base = Board.fromRows(P.st.boardRows);
  const row = pl.every(t => t.r === pl[0].r), col = pl.every(t => t.c === pl[0].c);
  if (!row && !col) { el.append(h('span', { class: 'bad' }, 'ตัวอักษรต้องอยู่แถวหรือคอลัมน์เดียวกัน')); return; }
  const sc = scoreMove(base, pl, row ? 'H' : 'V');
  if (!sc.ok) el.append(h('span', { class: 'bad' }, `ยังเล่นไม่ได้: ${sc.error}`));
  else el.append(h('b', {}, `+${sc.score} `), ...sc.words.map(w => h('span', { class: `chip ${w.main ? 'main' : ''}` }, `${w.word.toUpperCase()} ${w.score}`)), h('span', { class: 'muted small' }, ' (คำยังไม่ถูกตรวจจนกว่าจะกดเล่น)'));
}

function exchangeDialog() {
  const sel = new Set(); const rack = [...P.st.humanRack];
  const dlg = h('dialog', { class: 'dlg' }); document.body.append(dlg);
  const box = h('div', { class: 'rack' });
  rack.forEach((ch, i) => { const b = h('button', { class: 'xt', 'aria-pressed': 'false', onClick: () => { sel.has(i) ? sel.delete(i) : sel.add(i); b.classList.toggle('on', sel.has(i)); b.setAttribute('aria-pressed', sel.has(i)); } }, ch === '?' ? '␣' : ch); box.append(b); });
  dlg.append(h('h3', {}, 'เปลี่ยน Tile (Exchange)'), h('p', { class: 'muted small' }, P.st.bag < 7 ? 'ถุงมี Tile น้อยกว่า 7 ตัว - ไม่สามารถ Exchange ได้' : 'เลือก Tile ที่ต้องการเปลี่ยน'), box,
    h('div', { class: 'row gap' }, h('button', { class: 'btn primary', disabled: P.st.bag < 7, onClick: () => { const t = [...sel].map(i => rack[i]).join(''); dlg.close(); if (t) act(() => engine.gameExchange(t)); } }, 'เปลี่ยน'), h('button', { class: 'btn ghost', onClick: () => dlg.close() }, 'ยกเลิก')));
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
  const status = st.over ? h('div', { class: 'alert info' }, resultText(st)) : P.busy ? h('div', { class: 'alert info' }, '🤖 Bot กำลังคิด…') : h('div', { class: 'alert info' }, 'ตาของคุณ');
  root.append(h('div', { class: 'analyze' },
    h('div', { class: 'row between wrap gap' }, h('h2', {}, 'เล่นกับ Bot'), h('div', { class: 'muted small' }, `Lexicon ${getSettings().lexicon} · ${st.names[st.bot]} · ถุงเหลือ ${st.bag} tiles`)),
    h('div', { class: 'a-main' },
      h('div', { class: 'a-left' }, h('div', { class: 'scorebar' }, pbox(order[0]), pbox(order[1])), h('div', { class: 'board-wrap' }, P.editor.boardEl),
        h('div', { class: 'rackline' }, P.editor.rackEl, h('button', { class: 'btn sm ghost', disabled: !myTurn, onClick: () => P.editor.shuffle() }, 'สลับ'), h('button', { class: 'btn sm ghost', disabled: !myTurn, onClick: () => P.editor.recall() }, 'เก็บคืน')),
        h('div', { class: 'pv' }),
        h('div', { class: 'controls' }, h('button', { class: 'btn primary', disabled: !myTurn, onClick: play }, 'เล่น (Play)'), h('button', { class: 'btn', disabled: !myTurn, onClick: exchangeDialog }, 'Exchange'),
          h('button', { class: 'btn', disabled: !myTurn, onClick: () => confirm('Pass ตานี้?') && act(() => engine.gamePass()) }, 'Pass'), h('button', { class: 'btn danger', disabled: st.over || P.busy, onClick: () => confirm('ยอมแพ้และจบเกม?') && act(async () => { const r = await engine.gameResign(); return r; }) }, 'ยอมแพ้'))),
      h('div', { class: 'a-right' }, h('div', { class: 'tab-body' }, status, P.msg ? h('div', { class: `alert ${P.msg.kind === 'err' ? 'err' : 'info'}` }, P.msg.text) : null,
        st.over ? overCard(st) : null,
        poolView(st),
        h('h4', {}, 'ประวัติการเล่น'), h('ol', { class: 'hist-list' }, ...st.history.slice().reverse().map((m, i) => h('li', { class: m.player === st.human ? 'me' : 'bot' }, h('b', {}, st.names[m.player]), ` ${m.text} `, h('span', { class: 'muted' }, m.score ? `+${m.score}` : ''), m.bingo ? ' 🎯' : null))),
        h('p', { class: 'muted small' }, 'กติกา: คำที่ไม่อยู่ใน Lexicon จะถูกปฏิเสธทันที (ไม่มีระบบ challenge) · จบเกมเมื่อ Tile หมดหรือ Pass/Exchange ติดกัน 6 ครั้ง')))),
  ));
  updatePreview();
}
const resultText = (st) => { const r = st.result; const w = r.winner === 'tie' ? 'เสมอ' : `${st.names[r.winner]} ชนะ`; return `จบเกม: ${w} (${st.scores[st.human]} - ${st.scores[st.bot]}) · ${r.reason === 'out' ? 'ใช้ Tile หมด' : r.reason === 'passes' ? 'Pass ติดกัน 6 ครั้ง' : 'ยอมแพ้'}`; };
function overCard(st) {
  return h('div', { class: 'card' }, h('h3', {}, 'จบเกม'), h('p', {}, resultText(st)),
    h('div', { class: 'row gap wrap' }, h('button', { class: 'btn primary', onClick: () => { location.hash = '#/analyze'; analyze.runAnalysis(st.gcg); } }, 'วิเคราะห์เกมนี้ (Professional Analysis)'),
      h('button', { class: 'btn', onClick: () => download('human-vs-bot.gcg', st.gcg, 'text/plain') }, 'ดาวน์โหลด GCG'), h('button', { class: 'btn ghost', onClick: () => { P.st = null; P.editor.setBase(new Board()); P.editor.setRack(''); render(); } }, 'เกมใหม่')));
}
function setupView() {
  const S = P.setup;
  return h('div', { class: 'card input-card' }, h('h2', {}, 'เล่นกับ Bot'), h('p', { class: 'muted' }, 'เล่น Scrabble บนกระดานจริงกับ Bot (Engine เดียวกับที่ใช้วิเคราะห์) เมื่อจบเกมระบบจะสร้าง GCG และวิเคราะห์ทุก Move ให้'),
    P.msg ? h('div', { class: 'alert err' }, P.msg.text) : null,
    h('div', { class: 'field' }, h('label', {}, 'ชื่อของคุณ'), h('input', { class: 'inp', value: S.name, maxlength: 24, onInput: (e) => { S.name = e.target.value; } })),
    h('div', { class: 'field' }, h('label', {}, 'ระดับ Bot'), h('select', { class: 'inp', onChange: (e) => { S.level = e.target.value; } },
      ...[['easy', 'Easy - เล่นคำที่คะแนนปานกลาง/ต่ำ'], ['medium', 'Medium - สุ่มจาก 4 อันดับแรกของ Equity'], ['strong', 'Strong - เล่น Move ที่ Equity สูงสุดเสมอ']].map(([v, l]) => h('option', { value: v, selected: S.level === v }, l)))),
    h('div', { class: 'field' }, h('label', {}, 'ผู้เล่นก่อน'), h('select', { class: 'inp', onChange: (e) => { S.humanFirst = e.target.value === 'me'; } }, h('option', { value: 'me', selected: S.humanFirst }, 'ฉัน'), h('option', { value: 'bot', selected: !S.humanFirst }, 'Bot'))),
    h('button', { class: 'btn primary lg', disabled: P.busy, onClick: start }, P.busy ? 'กำลังเตรียมเกม…' : 'เริ่มเกม'));
}

function poolView(st) {
  const un = st.unseen; const total = un.reduce((a, b) => a + b, 0);
  return h('div', { class: 'pool' }, h('h4', {}, `ถุงเบี้ย: เหลือ ${st.bag} ตัว · Tile ที่ยังไม่เห็น ${total} (ถุง + Rack ของ Bot ${st.botRackCount})`),
    h('div', { class: 'poolgrid' }, ...un.map((n, i) => h('span', { class: `pt ${n === 0 ? 'zero' : ''}`, title: `${i === 26 ? 'Blank' : String.fromCharCode(65 + i)}: ${n}` }, i === 26 ? '␣' : String.fromCharCode(65 + i), h('sub', {}, String(n))))),
    h('p', { class: 'muted small' }, 'Bot หยิบ tile จากถุงใบเดียวกับคุณ - ทุกครั้งที่ใครเล่น tile ในถุงจะลดลงตามจำนวนที่เติมกลับเข้า Rack'));
}
