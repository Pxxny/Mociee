import { h, clear, fmt, signed, download } from './dom.js';
import { createBoard, tileEl } from './board-view.js';
import { lineChart, stackedBars } from './charts.js';
import { getSettings, CLASS_INFO, toast } from './store.js';
import * as engine from './engine-client.js';
import * as db from './db.js';
import { parseGcg, rebuildBoard } from '../engine/gcg.js';
import { CLASSES } from '../engine/constants.js';
import { manualView } from './manual.js';
import { setSettings } from './store.js';

const S = { gcg: '', result: null, turns: [], meta: null, running: false, progress: { done: 0, total: 0 }, complete: false, cur: 0, preview: null, tab: 'move', playing: false, cross: false, recordId: null, error: null, lenSel: null };
const STAGE = { cur: null, turn: null, log: [] };
let root = null, boardCtl = null, timer = null, raf = 0, keyHandler = null;
const SAMPLES = [['selfplay-sample.gcg', 'เกมตัวอย่าง 1 (self-play)'], ['selfplay-sample-2.gcg', 'เกมตัวอย่าง 2 (self-play)'], ['spec-example.gcg', 'ตัวอย่างจาก Brief (มี warning)']];
export const hasGame = () => S.turns.length > 0 || S.running;

const nameOf = (p) => (S.result?.meta.players[p] || S.meta?.players[p])?.name || `Player ${p + 1}`;
const clsColor = (c) => `var(--c-${CLASS_INFO[c].css})`;
const badge = (c) => h('span', { class: `badge ${CLASS_INFO[c].css}`, title: CLASS_INFO[c].label }, h('b', {}, CLASS_INFO[c].sym), ' ', CLASS_INFO[c].label);

export function mount(container) {
  root = container; boardCtl = boardCtl || createBoard();
  keyHandler = (e) => {
    if (!S.turns.length || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowLeft') go(S.cur - 1); else if (e.key === 'ArrowRight') go(S.cur + 1);
    else if (e.key === 'Home') go(0); else if (e.key === 'End') go(S.turns.length - 1);
  };
  window.addEventListener('keydown', keyHandler);
  render();
}
export function unmount() { window.removeEventListener('keydown', keyHandler); stopPlay(); root = null; }

function schedule() { if (!root) return; cancelAnimationFrame(raf); raf = requestAnimationFrame(render); }
function go(i) { if (!S.turns.length) return; S.cur = Math.max(0, Math.min(S.turns.length - 1, i)); S.preview = null; if (S.playing && S.cur >= S.turns.length - 1) stopPlay(); render(); }
function stopPlay() { S.playing = false; clearInterval(timer); }
function togglePlay() {
  if (S.playing) { stopPlay(); render(); return; }
  S.playing = true; if (S.cur >= S.turns.length - 1) S.cur = 0;
  timer = setInterval(() => go(S.cur + 1), 1300); render();
}

export function reset() { stopPlay(); Object.assign(S, { gcg: '', result: null, turns: [], meta: null, running: false, progress: { done: 0, total: 0 }, complete: false, cur: 0, preview: null, tab: 'move', recordId: null, error: null }); schedule(); }

export function loadRecord(rec) {
  stopPlay();
  Object.assign(S, { gcg: rec.gcg, result: rec.result, turns: rec.result.turns, meta: rec.result.meta, running: false, complete: rec.result.complete, cur: 0, preview: null, tab: 'summary', recordId: rec.id, error: null, progress: { done: rec.result.turns.length, total: rec.result.turns.length } });
}

export async function runAnalysis(gcg, { recordId = null } = {}) {
  const set = getSettings();
  stopPlay();
  const parsed = parseGcg(gcg);
  if (!parsed.events.length) { toast('ไม่พบ Turn ใน GCG นี้ - ตรวจสอบรูปแบบไฟล์', 'error'); S.error = 'GCG ไม่มีรายการ Turn ที่อ่านได้' + (parsed.errors[0] ? ` (${parsed.errors[0].message})` : ''); schedule(); return; }
  STAGE.cur = { step: 'lexicon' }; STAGE.turn = null; STAGE.log = [];
  Object.assign(S, { gcg, result: null, turns: [], meta: { players: parsed.players }, running: true, complete: false, cur: 0, preview: null, tab: 'move', recordId, error: null, progress: { done: 0, total: parsed.events.length } });
  schedule();
  try {
    const st = engine.getStatus();
    if (st.state !== 'ready' || st.lexicon !== set.lexicon) await engine.loadLexicon(set.lexicon, (await db.getPref('leaveTable')) || null);
    const res = await engine.analyze(gcg, set, (m) => {
      if (m.type === 'stage') { if (m.step === 'start') STAGE.turn = m; STAGE.cur = m; schedule(); return; }
      const { done, total, turn } = m; S.turns[turn.idx] = turn; S.progress = { done, total };
      const a = turn.analysis;
      STAGE.log.push(a?.status === 'done' ? `Turn ${turn.idx + 1} ✓ ${a.actual.word} (${a.actual.score}) เทียบ best ${a.best.word} (${a.best.score}) → ${a.classification}, loss ${a.loss}` : `Turn ${turn.idx + 1} ข้าม: ${a?.reason}`);
      if (STAGE.log.length > 6) STAGE.log.shift(); schedule();
    });
    S.result = res; S.turns = res.turns; S.meta = res.meta; S.complete = res.complete; S.running = false;
    if (!res.complete) toast('ยกเลิกการวิเคราะห์ - ผลที่แสดงยังไม่สมบูรณ์ และไม่ถูกบันทึก', 'info');
    else {
      S.tab = 'summary'; S.cur = 0;
      const rec = makeRecord(res, gcg, recordId); S.recordId = rec.id; await db.saveGame(rec);
      toast('วิเคราะห์เสร็จและบันทึกใน Game History แล้ว');
    }
  } catch (e) { S.running = false; S.error = e.message; toast(e.message, 'error'); }
  schedule();
}

function makeRecord(res, gcg, id) {
  const f = res.summary.final, sc = res.meta.finalScores;
  return {
    id: id || `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, date: new Date().toISOString(),
    players: res.meta.players.map(p => p.name), finalScores: sc, winner: sc[0] === sc[1] ? 'Tie' : res.meta.players[sc[0] > sc[1] ? 0 : 1].name,
    moves: res.turns.length, accuracy: f.map(x => x.accuracy), mistakes: f.map(x => x.mistakes), blunders: f.map(x => x.blunders),
    counts: f.map(x => x.counts), avgLoss: f.map(x => x.avgLoss), engineVersion: res.engineVersion, lexicon: res.lexicon, mode: res.mode, gcg, result: res,
  };
}

/* ------------------------------------------------------------------ rendering */
function render() {
  if (!root) return;
  clear(root);
  if (!S.turns.length && !S.running) { root.append(modeSwitch(), getSettings().inputMode === 'manual' ? manualView((g) => runAnalysis(g), render) : inputView()); return; }
  root.append(h('div', { class: 'analyze' },
    header(),
    h('div', { class: 'a-main' }, leftPane(), rightPane()),
    timeline()));
  updateBoard();
}

function modeSwitch() {
  const m = getSettings().inputMode;
  const b = (k, label, desc) => h('button', { role: 'tab', 'aria-selected': m === k, class: `seg ${m === k ? 'on' : ''}`, onClick: () => { setSettings({ inputMode: k }); render(); } }, h('b', {}, label), h('span', { class: 'muted small' }, desc));
  return h('div', { class: 'segs', role: 'tablist', 'aria-label': 'Analyze input mode' }, b('gcg', 'แบบเดิม: Import GCG', 'วางหรือเลือกไฟล์ GCG'), b('manual', 'แบบง่าย: กรอกบนกระดาน', 'วาง tile เองทีละ Turn ไม่ต้องมี GCG'));
}
function inputView() {
  const set = getSettings(); const st = engine.getStatus();
  const ta = h('textarea', { class: 'gcg-in', rows: 12, placeholder: '#player1 nick Name\n#player2 nick Name\n>nick: AEINRST 8D RETAINS +66 66\n...\n\nวางเนื้อหา GCG ที่นี่ หรือเลือกไฟล์ .gcg', spellcheck: 'false' }, S.gcg);
  const file = h('input', { type: 'file', accept: '.gcg,.txt,text/plain', class: 'hidden', onChange: async (e) => { const f = e.target.files[0]; if (f) { ta.value = await f.text(); } } });
  const loadSample = async (f) => { try { const r = await fetch(new URL(`samples/${f}`, document.baseURI)); if (!r.ok) throw new Error(r.status); ta.value = await r.text(); } catch (e) { toast('โหลดตัวอย่างไม่ได้: ' + e.message, 'error'); } };
  return h('div', { class: 'card input-card' },
    h('h2', {}, 'วิเคราะห์เกม Scrabble'),
    h('p', { class: 'muted' }, 'นำเข้าเกมที่เล่นจบแล้วในรูปแบบ GCG ระบบจะ replay ทุก Turn, สร้าง Board State จริง, ให้ Engine หา Best Move และเทียบกับ Move ที่เล่นจริง'),
    S.error ? h('div', { class: 'alert err' }, S.error) : null,
    ta,
    h('div', { class: 'row wrap gap' },
      h('button', { class: 'btn primary', onClick: () => { if (!ta.value.trim()) return toast('กรุณาวางหรือเลือกไฟล์ GCG ก่อน', 'error'); runAnalysis(ta.value); } }, 'เริ่มวิเคราะห์'),
      h('button', { class: 'btn', onClick: () => file.click() }, 'เลือกไฟล์ .gcg'), file,
      h('span', { class: 'muted' }, 'ตัวอย่าง:'), ...SAMPLES.map(([f, l]) => h('button', { class: 'btn ghost', onClick: () => loadSample(f) }, l))),
    h('div', { class: 'engine-note' },
      h('div', {}, '🔤 Lexicon: ', h('b', {}, set.lexicon), ' · ', st.state === 'ready' ? `โหลดแล้ว ${st.size.toLocaleString()} คำ` : st.state === 'loading' ? 'กำลังโหลด…' : st.state === 'error' ? `ผิดพลาด: ${st.error}` : 'จะโหลดเมื่อเริ่มวิเคราะห์'),
      h('div', {}, '⚙️ โหมด: ', h('b', {}, set.evaluationMode === 'static' ? 'Static Evaluation (ไม่มี Win Probability)' : `Simulation (${set.analysisDepth}-ply, ${set.simulationCount} trials × ${set.topCandidates} candidates)`)),
      h('div', {}, '🦀 Engine: ', h('b', {}, st.engine === 'rust-wasm' ? 'Rust/WASM (Static review)' : 'JavaScript'), st.engine === 'rust-wasm' ? ' · Simulation ใช้ JavaScript' : st.state === 'ready' ? ` · โหลด WASM ไม่สำเร็จ จึงใช้ JS (ผลเหมือนกัน): ${st.wasmError || 'ไม่ทราบสาเหตุ'}` : ''),
      h('div', {}, '📊 Leave values: ', st.leave)));
}

function header() {
  const set = getSettings(); const done = S.progress.done; const total = STAGE.turn && S.running ? STAGE.turn.total : S.progress.total;
  const run = S.running;
  return h('div', { class: 'a-head' },
    h('div', {},
      h('h2', {}, `${nameOf(0)} vs ${nameOf(1)}`),
      h('div', { class: 'muted small' }, S.result ? `${S.result.lexicon} · ${S.result.mode === 'static' ? 'Static Evaluation' : 'Simulation + Endgame'} · Engine v${S.result.engineVersion} (${S.result.engineImpl === 'rust-wasm' ? 'Rust/WASM' : 'JavaScript'}) · ${S.result.leaveSource === 'table' ? 'trained leave table' : 'heuristic leaves'}` : `${set.lexicon} · กำลังวิเคราะห์…`)),
    h('div', { class: 'row gap wrap' },
      run ? h('button', { class: 'btn danger', onClick: () => { engine.cancel(); } }, 'ยกเลิก') : null,
      !run && S.gcg ? h('button', { class: 'btn', onClick: () => runAnalysis(S.gcg, { recordId: S.recordId }) }, 'วิเคราะห์ใหม่') : null,
      S.result && S.complete ? h('button', { class: 'btn', onClick: () => download(`scrabble-analysis-${Date.now()}.json`, JSON.stringify(S.result, null, 1)) }, 'Export JSON') : null,
      h('button', { class: 'btn ghost', onClick: () => { reset(); } }, 'เกมใหม่')),
    run ? h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': done, 'aria-valuemax': total }, h('div', { style: { width: `${total ? done / total * 100 : 0}%` } }), h('span', {}, `วิเคราะห์เสร็จแล้ว ${done}/${total} Turn - ผลยังไม่ใช่ผลลัพธ์สุดท้าย`)) : null,
    run ? stagePanel() : null,
    S.result && !S.complete ? h('div', { class: 'alert warn' }, 'การวิเคราะห์ถูกยกเลิกกลางคัน: ผลด้านล่างยังไม่สมบูรณ์ (ไม่แสดง Accuracy/Dashboard)') : null,
    S.error ? h('div', { class: 'alert err' }, S.error) : null,
    ...(S.result?.unsupported || []).map(u => h('div', { class: 'alert err' }, '⛔ ' + u)),
    ...((S.result?.warnings || []).slice(0, 6).map(u => h('div', { class: 'alert warn' }, '⚠ ' + u))));
}

function stageText(st) {
  const who = (p) => nameOf(p);
  switch (st.step) {
    case 'lexicon': return 'กำลังโหลดพจนานุกรมและสร้างโครงสร้างค้นหาคำ (trie)…';
    case 'start': {
      const mv = st.kind === 'play' ? `เล่น ${st.word.toUpperCase()} @${st.pos} (${st.score} คะแนน)${st.phony ? ' - ถูกท้าออก' : ''}` : st.kind === 'exchange' ? 'เปลี่ยน tile (Exchange)' : 'Pass';
      return `Turn ${st.idx + 1}/${st.total}: ${who(st.player)} ${mv}${st.rack ? ` · Rack ${st.rack}` : ''}`;
    }
    case 'unseen': return `นับ tile ที่ยังไม่เห็น: ถุงเหลือ ${st.bag}, tile ที่ไม่เห็นทั้งหมด ${st.unseen} (ใช้สุ่ม Rack คู่ต่อสู้)`;
    case 'movegen': return `Engine กำลังสร้างทุก Move ที่เป็นไปได้จาก Rack ${st.rack} บนกระดานตำแหน่งนี้ (ทั้งแนวนอน/แนวตั้ง, cross-checks)…`;
    case 'ranking': return `พบ ${st.count.toLocaleString()} plays ที่ลงได้ - กำลังคำนวณ Static Equity (คะแนน + leave + endgame adj.) ของทุก Move…`;
    case 'ranked': return `Move ที่ดีที่สุดตาม Static Equity: ${st.best.toString().toUpperCase()} (${st.bestScore} คะแนน, equity ${st.bestEquity}) จาก ${st.count.toLocaleString()} plays`;
    case 'sim': return `Monte Carlo Simulation: trial ${st.trial}/${st.trials} · ประเมิน ${st.active ?? st.candidates}/${st.candidates} candidates · ${st.plies} ply (สุ่ม Rack คู่ต่อสู้จาก tile ที่ไม่เห็น)`;
    case 'endgame': return `Endgame solver (alpha-beta, ลึก ${st.depth} ply): ค้นหา ${st.candidates} candidates โดยรู้ Rack คู่ต่อสู้แน่นอน…`;
    case 'classify': return 'เทียบ Move ที่เล่นจริงกับ Best Move แล้วคำนวณ Equity Loss และจัดระดับ…';
    default: return '';
  }
}
function stagePanel() {
  const st = STAGE.cur; if (!st) return null;
  const sim = st.step === 'sim' ? h('div', { class: 'mini' }, h('div', { style: { width: `${st.trials ? st.trial / st.trials * 100 : 0}%` } })) : null;
  const head = STAGE.turn && st.step !== 'lexicon' ? h('div', { class: 'stage-turn' }, stageText(STAGE.turn)) : null;
  return h('div', { class: 'stage', 'aria-live': 'polite' }, head, h('div', { class: 'stage-now' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), st.step === 'start' ? 'เตรียมวิเคราะห์ Turn นี้…' : stageText(st)), sim,
    STAGE.log.length ? h('ul', { class: 'stage-log' }, ...STAGE.log.map(l => h('li', {}, l))) : null);
}

function scoreBar() {
  const t = S.turns[S.cur]; const cum = t?.cum || [0, 0];
  const p = (i) => h('div', { class: `pbox ${t && t.player === i ? 'turn' : ''}` }, h('div', { class: 'pname' }, nameOf(i)), h('div', { class: 'pscore' }, String(cum[i])),
    S.complete && S.result ? h('div', { class: 'pacc' }, `Accuracy ${fmt(S.result.summary.final[i].accuracy)}%`) : null);
  return h('div', { class: 'scorebar' }, p(0), p(1));
}

function leftPane() {
  const t = S.turns[S.cur]; const n = S.turns.length;
  const rack = h('div', { class: 'rack' });
  if (t?.rack) {
    const used = [...(t.placed || []).map(x => (x.blank ? '?' : String.fromCharCode(64 + x.ch)))];
    for (const ch of t.rack) { const k = used.indexOf(ch); const u = k >= 0; if (u) used.splice(k, 1); rack.append(tileEl(ch, { used: u })); }
  }
  const slider = h('input', { type: 'range', min: 0, max: Math.max(0, n - 1), value: S.cur, class: 'slider', 'aria-label': 'Move slider', onInput: (e) => go(+e.target.value) });
  return h('div', { class: 'a-left' }, scoreBar(), h('div', { class: 'board-wrap' }, boardCtl.el),
    h('div', { class: 'rackline' }, h('span', { class: 'muted small' }, t ? `Rack ของ ${nameOf(t.player)}:` : ''), rack),
    h('div', { class: 'controls' },
      h('button', { class: 'btn icon', title: 'First move', onClick: () => go(0) }, '⏮'), h('button', { class: 'btn icon', title: 'Previous move (←)', onClick: () => go(S.cur - 1) }, '◀'),
      h('button', { class: 'btn icon primary', title: 'Auto replay', onClick: togglePlay }, S.playing ? '⏸' : '▶'),
      h('button', { class: 'btn icon', title: 'Next move (→)', onClick: () => go(S.cur + 1) }, '▶▶'), h('button', { class: 'btn icon', title: 'Last move', onClick: () => go(n - 1) }, '⏭'),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: S.cross, onChange: (e) => { S.cross = e.target.checked; updateBoard(); } }), 'Cross words')),
    slider, h('div', { class: 'muted small center' }, `Turn ${S.cur + 1} / ${n}`));
}

function currentPlay() {
  const t = S.turns[S.cur]; if (!t) return null;
  if (S.preview !== null) { const m = t.analysis?.top?.[S.preview] || (S.preview === 'actual' ? t.analysis?.actual : null); if (m) return { ghost: m.placed || [], words: m.words || [] }; }
  return null;
}
function updateBoard() {
  const t = S.turns[S.cur]; if (!t) { boardCtl.update({}); return; }
  const before = rebuildBoard(S.turns, S.cur);
  const pv = S.preview !== null && S.preview !== 'actual' ? t.analysis?.top?.[S.preview] : null;
  const words = pv ? (pv.words || []) : (t.words || []);
  const cross = S.cross ? words.filter(w => !w.main).flatMap(w => Array.from({ length: w.word.length }, (_, i) => ({ r: w.r + (w.dir === 'V' ? i : 0), c: w.c + (w.dir === 'H' ? i : 0) }))) : [];
  if (pv) boardCtl.update({ board: before, ghost: pv.placed || [], cross });
  else if (t.phony) boardCtl.update({ board: before, phony: t.placed, cross: [] });
  else { for (const p of t.placed) before.place(p.r, p.c, p.ch, p.blank); boardCtl.update({ board: before, highlight: t.placed, cross }); }
}

function rightPane() {
  const tabs = [['move', 'Move'], ['summary', 'Summary'], ['words', 'Words']];
  const body = S.tab === 'move' ? moveTab() : S.tab === 'summary' ? summaryTab() : wordsTab();
  return h('div', { class: 'a-right' }, h('div', { class: 'tabs', role: 'tablist' }, ...tabs.map(([k, l]) => h('button', { role: 'tab', class: `tab ${S.tab === k ? 'on' : ''}`, 'aria-selected': S.tab === k, onClick: () => { S.tab = k; render(); } }, l))), h('div', { class: 'tab-body' }, body));
}

/* ---------- Move tab */
function moveTab() {
  const t = S.turns[S.cur]; const set = getSettings();
  if (!t) return h('div', { class: 'muted' }, 'รอ Engine ส่งผลของ Turn แรก…');
  const a = t.analysis;
  const head = h('div', { class: 'mhead' }, h('div', {}, h('b', {}, nameOf(t.player)), h('span', { class: 'muted' }, ` · Turn ${t.idx + 1} · ${kindText(t)}`)), a?.status === 'done' ? badge(a.classification) : null);
  if (!a) return h('div', {}, head, h('div', { class: 'alert info' }, 'Turn นี้ยังวิเคราะห์ไม่เสร็จ…'));
  if (a.status !== 'done') return h('div', {}, head, h('div', { class: 'alert warn' }, `ไม่สามารถวิเคราะห์ Turn นี้ได้: ${a.reason}`), warnList(t, a));
  const sim = a.method !== 'static'; const eqKey = (m) => (sim ? m.simEquity ?? m.endgameValue : m.equity);
  const pre = S.preview;
  const stat = (k, v, cls) => h('div', { class: `stat ${cls || ''}` }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v));
  const win = !set.showWinProbability ? null : a.winPct === null ? stat('Win Probability', 'n/a (Static Evaluation - ไม่มี Simulation)', 'na') : stat('Win Probability', `${fmt(a.winPct)}% (best ${fmt(a.bestWinPct)}%) · ประมาณแบบจำกัด ply`);
  const eqLabel = a.method === 'static' ? 'Static Equity' : a.method === 'simulation' ? 'Simulation Equity (spread)' : 'Endgame value (spread)';
  const alts = h('table', { class: 'alts' },
    h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Move'), h('th', {}, 'Score'), set.showEquity ? h('th', {}, sim ? 'Sim Eq' : 'Static Eq') : null, sim && set.showEquity ? h('th', {}, 'Static') : null, sim && set.showWinProbability ? h('th', {}, 'Win%') : null)),
    h('tbody', {}, ...a.top.map((m, i) => h('tr', { class: pre === i ? 'sel' : '', tabindex: 0, onClick: () => { S.preview = pre === i ? null : i; render(); }, onKeydown: (e) => { if (e.key === 'Enter') { S.preview = i; render(); } } },
      h('td', {}, String(i + 1)), h('td', { class: 'mv' }, m.type === 'play' ? [h('b', {}, m.word), h('span', { class: 'muted small' }, ` ${m.pos}`)] : m.word),
      h('td', {}, String(m.score)), set.showEquity ? h('td', {}, fmt(eqKey(m))) : null, sim && set.showEquity ? h('td', { class: 'muted' }, fmt(m.equity)) : null, sim && set.showWinProbability ? h('td', {}, m.winPct != null ? fmt(m.winPct, 0) + '%' : '–') : null))));
  const picked = typeof pre === 'number' ? a.top[pre] : null;
  const sameAsBest = a.actual.type === a.best.type && a.actual.word === a.best.word && a.actual.pos === a.best.pos;
  return h('div', {}, head,
    h('div', { class: 'statgrid' },
      stat('Actual Move', `${a.actual.word}${a.actual.pos ? ' @' + a.actual.pos : ''}`), stat('Actual Score', String(a.actual.score)),
      stat('Best Move', `${a.best.word}${a.best.pos ? ' @' + a.best.pos : ''}${sameAsBest ? ' (played)' : ''}`), stat('Best Move Score', String(a.best.score)),
      set.showEquity ? stat(`Actual ${eqLabel}`, fmt(eqKey(a.actual))) : null, set.showEquity ? stat(`Best ${eqLabel}`, fmt(eqKey(a.best))) : null,
      stat('Equity Loss', fmt(a.loss), a.loss > 12 ? 'bad' : ''), stat('Move accuracy', `${fmt(a.accuracy)}%`), win,
      stat('อันดับของ Move ที่เล่น', `#${a.rank} จาก ${a.legalPlays + 2} ตัวเลือก`), stat('Tiles in bag / unseen', `${a.bag} / ${a.unseen}`)),
    h('div', { class: 'row gap wrap' },
      a.best.type === 'play' && !sameAsBest ? h('button', { class: 'btn', onClick: () => { S.preview = 0; render(); } }, 'ดู Best Move บนกระดาน') : null,
      S.preview !== null ? h('button', { class: 'btn ghost', onClick: () => { S.preview = null; render(); } }, 'กลับไปที่ Move ที่เล่นจริง') : null),
    t.words?.length ? h('div', { class: 'cw' }, h('b', {}, 'คำที่เกิดจาก Move จริง: '), ...t.words.map(w => h('span', { class: `chip ${w.main ? 'main' : ''}` }, `${w.word.toUpperCase()} ${w.score}`)), t.bingo ? h('span', { class: 'chip bingo' }, 'BINGO +50') : null) : null,
    h('h4', {}, 'Alternative Moves (Top 5) ', h('span', { class: 'muted small' }, a.method === 'static' ? '· Static Equity = Score + Leave + Endgame adj.' : a.method === 'simulation' ? `· Simulation ${a.actual.simN ?? ''} trials, ply-limited` : '· Endgame search (ลึกจำกัด)')),
    alts,
    picked ? pickedCard(picked, a) : h('div', { class: 'muted small' }, 'คลิกแถวเพื่อ Preview บนกระดาน และดูเหตุผลของอันดับ'),
    a.bingoMissed ? h('div', { class: 'alert warn' }, `พลาด Bingo: ${a.bestBingo.word} @${a.bestBingo.pos} (${a.bestBingo.score} คะแนน)`) : null,
    warnList(t, a));
}
function kindText(t) { return t.kind === 'play' ? (t.phony ? 'Play (challenged off)' : 'Play') : t.kind === 'exchange' ? 'Exchange' : 'Pass'; }
function warnList(t, a) { const w = [...(t.warnings || []), ...(a?.flags || [])]; return w.length ? h('ul', { class: 'flags' }, ...w.map(x => h('li', {}, x))) : null; }

function pickedCard(m, a) {
  const best = a.top[0]; const idx = S.preview;
  const reasons = [];
  if (idx === 0) reasons.push('อันดับ 1: ผลรวม equity (คะแนน + leave + ปรับ endgame) สูงที่สุดในทุก Move ที่ Engine สร้างได้');
  else {
    const ds = m.score - best.score, dl = (m.leaveValue ?? 0) - (best.leaveValue ?? 0);
    if (ds > 0 && dl < 0) reasons.push(`ทำคะแนนได้มากกว่าอันดับ 1 อยู่ ${ds} แต่ leave แย่กว่า ${fmt(-dl)} จึงมี equity ต่ำกว่า`);
    else if (ds < 0 && dl > 0) reasons.push(`คะแนนน้อยกว่าอันดับ 1 ${-ds} แต่ leave ดีกว่า ${fmt(dl)} - ไม่พอชดเชย`);
    else if (ds < 0) reasons.push(`คะแนนน้อยกว่าอันดับ 1 ${-ds} และ leave ไม่ดีกว่าพอที่จะชดเชย`);
    else reasons.push(`คะแนนไล่เลี่ยกับอันดับ 1 แต่ leave ด้อยกว่า ${fmt(-dl)}`);
  }
  if (a.method !== 'static' && m.simEquity !== undefined) reasons.push(`Simulation ให้ spread เฉลี่ย ${fmt(m.simEquity)} ± ${fmt(m.simSE)} จาก ${m.simN} trials`);
  if (m.bingo) reasons.push('เป็น Bingo (+50)');
  return h('div', { class: 'picked' },
    h('div', {}, h('b', {}, m.word), ' ', m.pos ? h('span', { class: 'muted' }, `@${m.pos}`) : null),
    h('div', { class: 'statgrid small' }, h('div', { class: 'stat' }, h('span', { class: 'k' }, 'Score'), h('span', { class: 'v' }, String(m.score))),
      h('div', { class: 'stat' }, h('span', { class: 'k' }, 'Rack leave'), h('span', { class: 'v' }, m.leave || '(ไม่เหลือ)')),
      h('div', { class: 'stat' }, h('span', { class: 'k' }, 'Leave value'), h('span', { class: 'v' }, a.bag === 0 ? `adj ${signed(m.adj)}` : signed(m.leaveValue))),
      h('div', { class: 'stat' }, h('span', { class: 'k' }, 'Static equity'), h('span', { class: 'v' }, fmt(m.equity)))),
    m.words?.length ? h('div', { class: 'cw' }, ...m.words.map(w => h('span', { class: `chip ${w.main ? 'main' : ''}` }, `${w.word.toUpperCase()} ${w.score}`))) : null,
    h('ul', { class: 'flags ok' }, ...reasons.map(r => h('li', {}, r))));
}

/* ---------- Summary tab */
function summaryTab() {
  if (!S.complete || !S.result) return h('div', { class: 'alert info' }, S.running ? 'Dashboard จะแสดงเมื่อวิเคราะห์ครบทุก Turn (ผลระหว่างทางไม่ใช่ผลสุดท้าย)' : 'ไม่มีผลวิเคราะห์ที่สมบูรณ์');
  const R = S.result, F = R.summary.final, set = getSettings();
  const row = (label, fn) => h('tr', {}, h('th', {}, label), h('td', {}, fn(0)), h('td', {}, fn(1)));
  const acc = (i) => h('div', { class: 'acc' }, h('div', { class: 'ring', style: { '--p': F[i].accuracy ?? 0 } }, h('span', {}, F[i].accuracy === null ? '–' : fmt(F[i].accuracy, 0) + '%')), h('div', { class: 'small' }, nameOf(i)));
  const diff = R.turns.map((t, i) => ({ x: i, y: t.cum[0] - t.cum[1], label: signed(t.cum[0] - t.cum[1], 0) }));
  const cumLoss = [0, 1].map(p => { let c = 0; return R.turns.filter(t => t.analysis.status === 'done').map(t => { if (t.player === p) c += t.analysis.loss; return { x: t.idx, y: Math.round(c * 10) / 10 }; }); });
  const wins = R.turns.filter(t => t.analysis.status === 'done' && t.analysis.winPct !== null).map(t => ({ x: t.idx, y: t.player === 0 ? t.analysis.winPct : 100 - t.analysis.winPct, label: `${fmt(t.player === 0 ? t.analysis.winPct : 100 - t.analysis.winPct)}% (${nameOf(0)})` }));
  const col = ['var(--p1)', 'var(--p2)'];
  const pick = (x) => { S.tab = 'move'; go(x); };
  return h('div', {},
    h('div', { class: 'accrow' }, acc(0), acc(1)),
    h('table', { class: 'dash' }, h('thead', {}, h('tr', {}, h('th', {}), h('th', {}, nameOf(0)), h('th', {}, nameOf(1)))), h('tbody', {},
      row('Total Moves', i => F[i].moves), ...CLASSES.map(c => row({ Best: 'Best Moves', Excellent: 'Excellent Moves', Good: 'Good Moves', Inaccuracy: 'Inaccuracies', Mistake: 'Mistakes', Blunder: 'Blunders' }[c], i => h('span', { class: `dot ${CLASS_INFO[c].css}` }, F[i].counts[c]))),
      row('Average Equity Loss', i => fmt(F[i].avgLoss)), row('Total Score', i => F[i].score), row('Bingos', i => F[i].bingos), row('Phony plays', i => F[i].phonies),
      set.showWinProbability ? row('Average Win Probability', i => F[i].avgWinPct === null ? 'n/a (Static)' : fmt(F[i].avgWinPct) + '%') : null)),
    h('p', { class: 'muted small' }, `Accuracy = ค่าเฉลี่ยของ 100·e^(−equity loss / ${R.settings.accuracyTau}) ต่อ Move (ไม่ใช่สัดส่วน Best Move) · เกณฑ์ Equity loss: Best ≤ ${R.settings.thresholds.best}, Excellent ≤ ${R.settings.thresholds.excellent}, Good ≤ ${R.settings.thresholds.good}, Inaccuracy ≤ ${R.settings.thresholds.inaccuracy}, Mistake ≤ ${R.settings.thresholds.mistake}, มากกว่านั้น Blunder`),
    h('h4', {}, 'Score Difference Throughout Game ', h('span', { class: 'muted small' }, `(+ = ${nameOf(0)} นำ)`)), lineChart({ series: [{ name: 'Score diff', color: 'var(--accent)', points: diff }], onPick: pick, area: true, yLabel: 'Score difference' }),
    h('h4', {}, 'Equity Difference Throughout Game ', h('span', { class: 'muted small' }, '(Equity loss สะสมของแต่ละคน - ยิ่งต่ำยิ่งแม่น)')), lineChart({ series: [0, 1].map(p => ({ name: nameOf(p), color: col[p], points: cumLoss[p] })), onPick: pick, yLabel: 'Cumulative equity loss' }),
    h('h4', {}, 'Win Probability Throughout Game'), wins.length ? lineChart({ series: [{ name: `Win% ${nameOf(0)}`, color: 'var(--accent)', points: wins }], zero: false, onPick: pick, yLabel: 'Win %' }) : h('div', { class: 'alert info' }, 'ไม่มี Win Probability: การวิเคราะห์นี้เป็น Static Evaluation ตั้งค่า Evaluation Mode = Simulation แล้ววิเคราะห์ใหม่เพื่อให้ Engine ประมาณค่า (ระบบไม่สร้างตัวเลขปลอม)'),
    h('h4', {}, 'Move Quality Distribution'), stackedBars({ rows: [0, 1].map(p => ({ label: nameOf(p), parts: CLASSES.map(c => ({ name: c, value: F[p].counts[c], color: clsColor(c) })) })) }),
    h('div', { class: 'legend' }, ...CLASSES.map(c => h('span', { class: 'lg' }, h('i', { style: { background: clsColor(c) } }), CLASS_INFO[c].label))),
    h('h4', {}, 'จุดเปลี่ยนสำคัญของเกม'), R.summary.moments.length ? h('ul', { class: 'moments' }, ...R.summary.moments.map(m => h('li', {}, h('button', { class: 'link', onClick: () => pick(m.turn) }, `Turn ${m.turn + 1}`), ` ${momentIcon(m.type)} ${m.text}`))) : h('div', { class: 'muted' }, 'ไม่พบเหตุการณ์สำคัญ'));
}
const momentIcon = (t) => ({ blunder: '💥', 'lead-change': '🔄', bingo: '🎯', endgame: '🏁' }[t] || '•');

/* ---------- Words tab */
function wordsTab() {
  if (!S.complete || !S.result) return h('div', { class: 'alert info' }, 'Word analysis จะแสดงเมื่อวิเคราะห์ครบทุก Turn');
  const R = S.result, P = R.summary.players;
  const lookupBox = h('input', { class: 'inp', placeholder: 'ค้นหาคำ…', onKeydown: (e) => { if (e.key === 'Enter' && e.target.value.trim()) showLookup(e.target.value.trim()); } });
  const wordChip = (w, extra) => h('button', { class: 'chip link', onClick: () => showLookup(w) }, w.replace(/[a-z]/g, c => c) + (extra ? ` ${extra}` : ''));
  const byLen = (p) => { const m = new Map(); P[p].playedWords.forEach(w => { const k = w.len; if (!m.has(k)) m.set(k, []); m.get(k).push(w); }); return m; };
  const m0 = byLen(0), m1 = byLen(1);
  const lens = Array.from({ length: 14 }, (_, i) => i + 2);
  const sel = S.lenSel;
  const study = new Map();
  [0, 1].forEach(p => { P[p].missedBingos.forEach(x => study.set(x.word.toUpperCase(), `Bingo ที่พลาด (${x.score})`)); P[p].bigMisses.forEach(x => study.set(x.word.toUpperCase(), `คะแนนสูงที่พลาด (${x.score})`)); });
  R.turns.forEach(t => { (t.warnings || []).forEach(w => { const mm = /Not in \w+: (.*)$/.exec(w); if (mm) mm[1].split(', ').forEach(x => study.set(x, 'ไม่อยู่ใน Lexicon')); }); });
  return h('div', {},
    h('div', { class: 'row gap' }, lookupBox, h('button', { class: 'btn', onClick: () => lookupBox.value.trim() && showLookup(lookupBox.value.trim()) }, 'ดูคำ')),
    h('h4', {}, 'คำที่เล่นได้ แยกตามความยาว'),
    h('table', { class: 'lens' }, h('thead', {}, h('tr', {}, h('th', {}, 'ความยาว'), h('th', {}, nameOf(0)), h('th', {}, nameOf(1)))), h('tbody', {}, ...lens.filter(l => m0.has(l) || m1.has(l)).map(l => h('tr', { class: sel === l ? 'sel' : '', onClick: () => { S.lenSel = sel === l ? null : l; render(); } }, h('td', {}, l), h('td', {}, String((m0.get(l) || []).length)), h('td', {}, String((m1.get(l) || []).length)))))),
    sel ? h('div', { class: 'wordlist' }, ...[0, 1].map(p => h('div', {}, h('b', {}, nameOf(p)), h('div', {}, ...((byLen(p).get(sel)) || []).map(w => wordChip(w.word.toUpperCase(), `(${w.score})`)))))) : null,
    h('h4', {}, 'Bingo Opportunities ที่พลาด'),
    ...[0, 1].map(p => P[p].missedBingos.length ? h('div', {}, h('b', {}, nameOf(p)), h('ul', { class: 'moments' }, ...P[p].missedBingos.map(x => h('li', {}, h('button', { class: 'link', onClick: () => { S.tab = 'move'; go(x.turn); } }, `Turn ${x.turn + 1}`), ' ', wordChip(x.word.toUpperCase()), ` @${x.pos} ${x.score} คะแนน - เล่นแทน ${x.played} (${x.playedScore})`)))) : h('div', { class: 'muted small' }, `${nameOf(p)}: ไม่พลาด Bingo ที่ Engine หาได้`)),
    h('h4', {}, 'High-scoring opportunities (ได้มากกว่าที่เล่น ≥ 20 คะแนน)'),
    ...[0, 1].map(p => P[p].bigMisses.length ? h('div', {}, h('b', {}, nameOf(p)), h('ul', { class: 'moments' }, ...P[p].bigMisses.map(x => h('li', {}, h('button', { class: 'link', onClick: () => { S.tab = 'move'; go(x.turn); } }, `Turn ${x.turn + 1}`), ' ', wordChip(x.word.toUpperCase()), ` ${x.score} vs ${x.played} ${x.playedScore}`)))) : null),
    h('h4', {}, 'คำศัพท์ที่ควรศึกษาเพิ่มเติม'), study.size ? h('div', { class: 'wordlist' }, ...[...study].map(([w, why]) => h('span', {}, wordChip(w), h('span', { class: 'muted small' }, ` ${why} `)))) : h('div', { class: 'muted' }, 'ไม่มีรายการ'));
}

async function showLookup(word) {
  const dlg = h('dialog', { class: 'dlg' }); document.body.append(dlg);
  dlg.append(h('div', { class: 'muted' }, 'กำลังค้นหา…')); dlg.showModal();
  dlg.addEventListener('close', () => dlg.remove());
  try {
    if (engine.getStatus().state !== 'ready') await engine.loadLexicon(getSettings().lexicon, (await db.getPref('leaveTable')) || null);
    const r = await engine.lookup(word); clear(dlg);
    dlg.append(h('h3', {}, r.word), h('div', {}, r.valid ? h('span', { class: 'badge best' }, `✓ ถูกต้องใน ${r.lexicon}`) : h('span', { class: 'badge blunder' }, `✗ ไม่อยู่ใน ${r.lexicon}`)),
      h('p', {}, h('b', {}, 'Front hooks: '), r.front.join(' ') || '–', h('br'), h('b', {}, 'Back hooks: '), r.back.join(' ') || '–'),
      h('p', {}, h('b', {}, `Anagrams (${r.anagrams.length}${r.anagrams.length === 60 ? '+' : ''}): `), r.anagrams.join(' ') || '–'),
      h('p', { class: 'muted small' }, 'ความหมาย: ไม่มีข้อมูล Dictionary definitions - ไฟล์ Lexicon ที่ใช้มีเฉพาะรายการคำ'),
      h('button', { class: 'btn', onClick: () => dlg.close() }, 'ปิด'));
  } catch (e) { clear(dlg); dlg.append(h('div', { class: 'alert err' }, e.message), h('button', { class: 'btn', onClick: () => dlg.close() }, 'ปิด')); }
}

/* ---------- Timeline */
function timeline() {
  const n = S.turns.length || S.progress.total; if (!n) return h('div');
  const W = Math.max(n * 22 + 40, 320), H = 74;
  const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, style: { minWidth: `${W}px` }, class: 'timeline', role: 'group', 'aria-label': 'Move timeline', __svg: true });
  const mk = (tag, props, ...k) => h(tag, { ...props, __svg: true }, ...k);
  svg.append(mk('text', { x: 4, y: 24, class: 'ctext' }, 'P1'), mk('text', { x: 4, y: 56, class: 'ctext' }, 'P2'));
  for (let i = 0; i < n; i++) {
    const t = S.turns[i]; const x = 34 + i * 22, y = t ? (t.player === 0 ? 20 : 52) : 36;
    const cls = t?.analysis?.status === 'done' ? t.analysis.classification : null;
    const g = mk('g', { class: 'tl-node', tabindex: t ? 0 : -1, role: 'button', 'aria-label': `Turn ${i + 1} ${cls || ''}`, onClick: () => t && (S.tab = 'move', go(i)), onKeydown: (e) => { if (e.key === 'Enter' && t) go(i); } });
    g.append(mk('circle', { cx: x, cy: y, r: S.cur === i ? 9 : 7, fill: cls ? clsColor(cls) : 'var(--muted)', class: S.cur === i ? 'cur' : '' }, mk('title', {}, t ? `Turn ${i + 1}: ${t.word || kindText(t)} ${cls ? '· ' + cls : ''}` : `Turn ${i + 1}`)));
    if (cls) g.append(mk('text', { x, y: y + 3.5, class: 'tl-sym', 'text-anchor': 'middle' }, CLASS_INFO[cls].sym));
    svg.append(g);
  }
  return h('div', { class: 'timeline-wrap' }, svg);
}
