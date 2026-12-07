import { h, clear, fmt, download } from './dom.js';
import { getSettings, setSettings, CLASS_INFO, toast } from './store.js';
import * as engine from './engine-client.js';
import * as db from './db.js';
import * as analyze from './analyze.js';
import { lineChart, stackedBars } from './charts.js';
import { CLASSES, DEFAULT_SETTINGS } from '../engine/constants.js';

export const go = (hash) => { location.hash = hash; };

/* ---------------------------------------------------------------- Home */
export async function home(el) {
  const st = engine.getStatus(); const set = getSettings();
  const games = (await db.listGames()).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
  el.append(
    h('section', { class: 'hero' },
      h('h1', {}, 'Scrabble Game Analyzer'),
      h('p', {}, 'รีวิวเกม Scrabble แบบ Chess.com Game Review: Engine จริงหา Best Move ทุก Turn, วัด Equity Loss, จัดระดับ Best → Blunder และสรุป Accuracy ของทั้งสองฝ่าย'),
      h('div', { class: 'row gap wrap' }, h('button', { class: 'btn primary lg', onClick: () => go('#/play') }, 'เล่นกับ Bot'), h('button', { class: 'btn lg', onClick: () => go('#/analyze') }, 'วิเคราะห์เกมใหม่'), h('button', { class: 'btn lg', onClick: () => go('#/history') }, 'Game History'))),
    h('div', { class: 'grid3' },
      h('div', { class: 'card' }, h('h3', {}, '1 · Import GCG'), h('p', { class: 'muted' }, 'อ่านชื่อผู้เล่น, Rack, ตำแหน่ง, คำ และคะแนน แล้วสร้าง Board State ย้อนหลัง พร้อมตรวจคะแนนทุก Turn ตามกฎจริง')),
      h('div', { class: 'card' }, h('h3', {}, '2 · Engine'), h('p', { class: 'muted' }, 'Move generator แบบ Appel-Jacobson (cross-checks, anchors) บน trie ของ Lexicon + Static Equity, Monte Carlo (ply-limited) และ Endgame solver แบบ alpha-beta')),
      h('div', { class: 'card' }, h('h3', {}, '3 · Review'), h('p', { class: 'muted' }, 'ดูกระดานทีละ Turn, Top 5 Alternatives พร้อมเหตุผล, กราฟ และคำที่ควรศึกษา'))),
    h('div', { class: 'card' }, h('h3', {}, 'สถานะ Engine'),
      h('ul', { class: 'status' },
        h('li', {}, 'Lexicon: ', h('b', {}, set.lexicon), ' · ', st.state === 'ready' ? `พร้อม (${st.size.toLocaleString()} คำ)` : 'จะโหลดเมื่อเริ่มวิเคราะห์'),
        h('li', {}, 'Leave table: ', h('b', {}, st.leaveSource === 'table' ? 'Trained table' : 'Heuristic (ไม่มี table ที่ผ่าน self-play)'), ' - Equity เป็น Static estimate'),
        h('li', {}, 'โหมด: ', h('b', {}, set.evaluationMode === 'static' ? 'Static Evaluation (ไม่แสดง Win Probability)' : 'Simulation')))),
    games.length ? h('div', { class: 'card' }, h('h3', {}, 'เกมล่าสุด'), historyTable(games, el, false)) : null);
}

/* ---------------------------------------------------------------- History */
function historyTable(games, el, actions = true) {
  const tbl = h('table', { class: 'hist' }, h('thead', {}, h('tr', {}, ...['วันที่', 'ผู้เล่น', 'คะแนน', 'ผู้ชนะ', 'Moves', 'Accuracy', 'Mistakes', 'Blunders', ''].map(x => h('th', {}, x)))),
    h('tbody', {}, ...games.map(g => h('tr', {},
      h('td', {}, new Date(g.date).toLocaleString()), h('td', {}, g.players.join(' vs ')), h('td', {}, g.finalScores.join(' - ')), h('td', {}, g.winner), h('td', {}, g.moves),
      h('td', {}, g.accuracy.map(a => fmt(a) + '%').join(' / ')), h('td', {}, g.mistakes.join(' / ')), h('td', {}, g.blunders.join(' / ')),
      h('td', { class: 'acts' },
        h('button', { class: 'btn sm', onClick: () => { analyze.loadRecord(g); go('#/analyze'); } }, 'เปิด'),
        actions ? [h('button', { class: 'btn sm', title: 'วิเคราะห์ใหม่ด้วย Engine/ค่าตั้งปัจจุบัน', onClick: () => { go('#/analyze'); analyze.runAnalysis(g.gcg, { recordId: g.id }); } }, 'วิเคราะห์ใหม่'),
          h('button', { class: 'btn sm', onClick: () => download(`analysis-${g.id}.json`, JSON.stringify(g.result)) }, 'Export'),
          h('button', { class: 'btn sm danger', onClick: async () => { if (confirm('ลบเกมนี้?')) { await db.deleteGame(g.id); toast('ลบแล้ว'); nav(); } } }, 'ลบ')] : null)))));
  return h('div', { class: 'tablewrap' }, tbl);
}
const nav = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

export async function history(el) {
  const games = (await db.listGames()).sort((a, b) => b.date.localeCompare(a.date));
  const file = h('input', { type: 'file', accept: '.gcg,.txt', class: 'hidden', multiple: true, onChange: async (e) => {
    const f = e.target.files[0]; if (!f) return; const text = await f.text(); go('#/analyze'); analyze.runAnalysis(text);
  } });
  const jfile = h('input', { type: 'file', accept: '.json', class: 'hidden', onChange: async (e) => {
    try { const r = JSON.parse(await e.target.files[0].text()); const gcgText = r.gcg || ''; if (!r.turns) throw new Error('ไม่ใช่ไฟล์ Analysis JSON'); toast('Analysis JSON นี้ไม่มี GCG ต้นฉบับ: เปิดดูผลได้ แต่ re-analyze ไม่ได้'); analyze.loadRecord({ id: null, gcg: gcgText, result: r }); go('#/analyze'); } catch (err) { toast(err.message, 'error'); }
  } });
  el.append(h('div', { class: 'row between wrap gap' }, h('h2', {}, 'Game History'), h('div', { class: 'row gap' }, h('button', { class: 'btn', onClick: () => file.click() }, 'Import GCG'), file, h('button', { class: 'btn ghost', onClick: () => jfile.click() }, 'เปิด Analysis JSON'), jfile)),
    h('p', { class: 'muted small' }, `เก็บใน ${await db.storageKind()} ของเบราว์เซอร์นี้เท่านั้น`),
    games.length ? historyTable(games, el) : h('div', { class: 'card muted' }, 'ยังไม่มีเกมที่วิเคราะห์ - เริ่มจากหน้า Analyze'));
}

/* ---------------------------------------------------------------- Statistics */
export async function stats(el) {
  const games = await db.listGames();
  el.append(h('h2', {}, 'Statistics'));
  if (!games.length) { el.append(h('div', { class: 'card muted' }, 'ยังไม่มีข้อมูล - วิเคราะห์เกมก่อน')); return; }
  const names = [...new Set(games.flatMap(g => g.players))].sort();
  const sel = h('select', { class: 'inp', onChange: () => draw() }, ...names.map(n => h('option', { value: n }, n)));
  const out = h('div'); el.append(h('div', { class: 'row gap' }, h('label', {}, 'ผู้เล่น: '), sel), out);
  function draw() {
    clear(out); const me = sel.value;
    const rows = games.filter(g => g.players.includes(me)).sort((a, b) => a.date.localeCompare(b.date)).map(g => { const i = g.players.indexOf(me); return { g, i }; });
    const tot = Object.fromEntries(CLASSES.map(c => [c, 0])); let acc = 0, accN = 0, loss = 0, w = 0;
    rows.forEach(({ g, i }) => { CLASSES.forEach(c => tot[c] += g.counts[i][c]); if (g.accuracy[i] !== null) { acc += g.accuracy[i]; accN++; } loss += g.avgLoss[i] || 0; if (g.winner === me) w++; });
    out.append(h('div', { class: 'grid3' },
      h('div', { class: 'card big' }, h('div', { class: 'muted' }, 'เกมทั้งหมด'), h('div', { class: 'num' }, rows.length), h('div', { class: 'muted small' }, `ชนะ ${w} · แพ้/เสมอ ${rows.length - w}`)),
      h('div', { class: 'card big' }, h('div', { class: 'muted' }, 'Accuracy เฉลี่ย'), h('div', { class: 'num' }, accN ? fmt(acc / accN) + '%' : '–')),
      h('div', { class: 'card big' }, h('div', { class: 'muted' }, 'Equity loss เฉลี่ยต่อ Move'), h('div', { class: 'num' }, fmt(loss / rows.length)))),
      h('div', { class: 'card' }, h('h3', {}, 'Accuracy ตามเวลา'), lineChart({ series: [{ name: 'Accuracy', color: 'var(--accent)', points: rows.map(({ g, i }, k) => ({ x: k, y: g.accuracy[i], label: fmt(g.accuracy[i]) + '%' })) }], zero: false })),
      h('div', { class: 'card' }, h('h3', {}, 'Move Quality Distribution (ทุกเกม)'), stackedBars({ rows: [{ label: me, parts: CLASSES.map(c => ({ name: c, value: tot[c], color: `var(--c-${CLASS_INFO[c].css})` })) }] }),
        h('div', { class: 'legend' }, ...CLASSES.map(c => h('span', { class: 'lg' }, h('i', { style: { background: `var(--c-${CLASS_INFO[c].css})` } }), CLASS_INFO[c].label)))));
  }
  draw();
}

/* ---------------------------------------------------------------- Settings */
export async function settings(el) {
  const s = getSettings(); const avail = await engine.checkLexicons(); const st = engine.getStatus();
  const field = (label, input, note) => h('div', { class: 'field' }, h('label', {}, label), input, note ? h('div', { class: 'muted small' }, note) : null);
  const num = (key, min, max, step = 1) => h('input', { class: 'inp', type: 'number', min, max, step, value: s[key], onChange: (e) => setSettings({ [key]: Math.max(min, Math.min(max, +e.target.value)) }) });
  const thr = (k) => h('input', { class: 'inp sm', type: 'number', step: 0.05, value: s.thresholds[k], onChange: (e) => setSettings({ thresholds: { [k]: +e.target.value } }) });
  const chk = (key, label) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: s[key], onChange: (e) => setSettings({ [key]: e.target.checked }) }), label);
  const leaveFile = h('input', { type: 'file', accept: '.json', class: 'hidden', onChange: async (e) => {
    try { const obj = JSON.parse(await e.target.files[0].text()); if (typeof obj !== 'object' || !Object.keys(obj).length) throw new Error('ไฟล์ต้องเป็น JSON object ของ leave → value'); await db.setPref('leaveTable', obj); await engine.loadLexicon(s.lexicon, obj); toast(`โหลด Leave table ${Object.keys(obj).length} รายการแล้ว`); nav(); } catch (err) { toast(err.message, 'error'); }
  } });
  el.append(h('h2', {}, 'Settings'), h('div', { class: 'card' },
    field('Lexicon', h('select', { class: 'inp', onChange: (e) => { setSettings({ lexicon: e.target.value }); toast(`เลือก ${e.target.value}`); } },
      ...['CSW24', 'CSW21', 'NWL23'].map(n => h('option', { value: n, disabled: !avail[n], selected: s.lexicon === n }, `${n}${avail[n] ? '' : ' - ไม่พบไฟล์ data/' + n + '.txt'}`))),
      'ตัวเลือกที่ไม่มีไฟล์ถูกปิดไว้ วางไฟล์ word list (หนึ่งคำต่อบรรทัด) ใน data/ เพื่อเปิดใช้งาน'),
    field('Analyze Input Mode', h('select', { class: 'inp', onChange: (e) => setSettings({ inputMode: e.target.value }) }, h('option', { value: 'gcg', selected: s.inputMode === 'gcg' }, 'แบบเดิม - Import GCG'), h('option', { value: 'manual', selected: s.inputMode === 'manual' }, 'แบบง่าย - กรอกเกมบนกระดาน (วาง tile เอง)')), 'กำหนดว่าหน้า Analyze เปิดด้วยแบบไหน (สลับได้ที่หน้า Analyze ด้วย)'),
    field('Evaluation Mode', h('select', { class: 'inp', onChange: (e) => setSettings({ evaluationMode: e.target.value }) }, h('option', { value: 'static', selected: s.evaluationMode === 'static' }, 'Static Evaluation (เร็ว, ไม่มี Win%)'), h('option', { value: 'simulation', selected: s.evaluationMode === 'simulation' }, 'Simulation + Endgame solver (ช้ากว่า, มี Win%)')),
      'Simulation คือ Monte Carlo แบบจำกัด ply ที่สุ่ม rack คู่ต่อสู้จาก unseen tiles - Win% เป็นค่าประมาณ ไม่ใช่การเล่นจนจบเกม'),
    field('Analysis Depth (plies, Simulation)', h('select', { class: 'inp', onChange: (e) => setSettings({ analysisDepth: +e.target.value }) }, ...[2, 3].map(d => h('option', { value: d, selected: s.analysisDepth === d }, d)))),
    field('Simulation Count (trials ต่อ candidate)', num('simulationCount', 10, 1000, 10)), field('Top Candidate Count', num('topCandidates', 3, 30)),
    field('Endgame depth (plies)', num('endgameDepth', 2, 8)),
    field('เกณฑ์ Equity Loss (คะแนน)', h('div', { class: 'row gap wrap' }, ...['best', 'excellent', 'good', 'inaccuracy', 'mistake'].map(k => h('label', { class: 'small' }, `${k} ≤ `, thr(k)))), 'มากกว่า mistake = Blunder'),
    field('Accuracy τ', num('accuracyTau', 5, 500, 5), 'accuracy ต่อ Move = 100·exp(−loss/τ)'),
    h('div', { class: 'row gap wrap' }, chk('showWinProbability', 'Show Win Probability'), chk('showEquity', 'Show Equity'), h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: s.theme === 'light', onChange: (e) => setSettings({ theme: e.target.checked ? 'light' : 'dark' }) }), 'Light mode')),
    h('div', { class: 'row gap' }, h('button', { class: 'btn ghost', onClick: () => { setSettings(structuredClone(DEFAULT_SETTINGS)); nav(); } }, 'คืนค่าเริ่มต้น'))),
    h('div', { class: 'card' }, h('h3', {}, 'Leave table'),
      h('p', {}, 'สถานะ: ', h('b', {}, st.leaveSource === 'table' ? 'Trained leave table (อัปโหลดแล้ว)' : 'ไม่มี Leave table ที่ผ่าน self-play - ใช้ค่า Heuristic'), ' ', h('span', { class: 'muted small' }, st.leave)),
      h('p', { class: 'muted small' }, 'อัปโหลด JSON รูปแบบ {"AERST": 12.3, "?": 25.1, …} (key = ตัวอักษรของ leave เรียง A-Z และ ? ท้ายสุดของรายการ blank) เพื่อใช้แทน heuristic'),
      h('div', { class: 'row gap' }, h('button', { class: 'btn', onClick: () => leaveFile.click() }, 'อัปโหลด Leave table'), leaveFile,
        h('button', { class: 'btn ghost', onClick: async () => { await db.delPref('leaveTable'); await engine.loadLexicon(s.lexicon, null); toast('กลับไปใช้ heuristic'); nav(); } }, 'ใช้ Heuristic'))),
    h('div', { class: 'card' }, h('h3', {}, 'ข้อมูลใน Browser'), h('p', { class: 'muted' }, `Game History: ${await db.storageKind()}`)));
}
