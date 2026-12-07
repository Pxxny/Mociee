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
      h('p', {}, 'Scrabble game review in the style of Chess.com Game Review: a real engine finds the best move every turn, measures equity loss, grades each move from Best to Blunder and summarizes both players\' accuracy'),
      h('div', { class: 'row gap wrap' }, h('button', { class: 'btn primary lg', onClick: () => go('#/play') }, 'Play vs Bot'), h('button', { class: 'btn lg', onClick: () => go('#/analyze') }, 'Analyze a new game'), h('button', { class: 'btn lg', onClick: () => go('#/history') }, 'Game History'))),
    h('div', { class: 'grid3' },
      h('div', { class: 'card' }, h('h3', {}, '1 · Import GCG'), h('p', { class: 'muted' }, 'Reads player names, racks, positions, words and scores, rebuilds the board state turn by turn and re-checks every score against the real rules')),
      h('div', { class: 'card' }, h('h3', {}, '2 · Engine'), h('p', { class: 'muted' }, 'Appel-Jacobson move generator (cross-checks, anchors) on a lexicon trie + Static Equity, ply-limited Monte Carlo and an alpha-beta endgame solver')),
      h('div', { class: 'card' }, h('h3', {}, '3 · Review'), h('p', { class: 'muted' }, 'Step through the board turn by turn, see the top 5 alternatives with reasons, charts, and words worth studying'))),
    h('div', { class: 'card' }, h('h3', {}, 'Engine status'),
      h('ul', { class: 'status' },
        h('li', {}, 'Lexicon: ', h('b', {}, set.lexicon), ' · ', st.state === 'ready' ? `Ready (${st.size.toLocaleString()} words)` : 'loads when the analysis starts'),
        h('li', {}, 'Leave table: ', h('b', {}, st.leaveSource === 'table' ? 'Trained table' : 'Heuristic (no self-play trained table)'), ' - equity is a static estimate'),
        h('li', {}, 'Mode: ', h('b', {}, set.evaluationMode === 'static' ? 'Static Evaluation (no Win Probability shown)' : 'Simulation')))),
    games.length ? h('div', { class: 'card' }, h('h3', {}, 'Recent games'), historyTable(games, el, false)) : null);
}

/* ---------------------------------------------------------------- History */
function historyTable(games, el, actions = true) {
  const tbl = h('table', { class: 'hist' }, h('thead', {}, h('tr', {}, ...['Date', 'Players', 'Score', 'Winner', 'Moves', 'Accuracy', 'Mistakes', 'Blunders', ''].map(x => h('th', {}, x)))),
    h('tbody', {}, ...games.map(g => h('tr', {},
      h('td', {}, new Date(g.date).toLocaleString()), h('td', {}, g.players.join(' vs ')), h('td', {}, g.finalScores.join(' - ')), h('td', {}, g.winner), h('td', {}, g.moves),
      h('td', {}, g.accuracy.map(a => fmt(a) + '%').join(' / ')), h('td', {}, g.mistakes.join(' / ')), h('td', {}, g.blunders.join(' / ')),
      h('td', { class: 'acts' },
        h('button', { class: 'btn sm', onClick: () => { analyze.loadRecord(g); go('#/analyze'); } }, 'Open'),
        actions ? [h('button', { class: 'btn sm', title: 'Re-analyze with the current engine and settings', onClick: () => { go('#/analyze'); analyze.runAnalysis(g.gcg, { recordId: g.id }); } }, 'Re-analyze'),
          h('button', { class: 'btn sm', onClick: () => download(`analysis-${g.id}.json`, JSON.stringify(g.result)) }, 'Export'),
          h('button', { class: 'btn sm danger', onClick: async () => { if (confirm('Delete this game?')) { await db.deleteGame(g.id); toast('Deleted'); nav(); } } }, 'Delete')] : null)))));
  return h('div', { class: 'tablewrap' }, tbl);
}
const nav = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

export async function history(el) {
  const games = (await db.listGames()).sort((a, b) => b.date.localeCompare(a.date));
  const file = h('input', { type: 'file', accept: '.gcg,.txt', class: 'hidden', multiple: true, onChange: async (e) => {
    const f = e.target.files[0]; if (!f) return; const text = await f.text(); go('#/analyze'); analyze.runAnalysis(text);
  } });
  const jfile = h('input', { type: 'file', accept: '.json', class: 'hidden', onChange: async (e) => {
    try { const r = JSON.parse(await e.target.files[0].text()); const gcgText = r.gcg || ''; if (!r.turns) throw new Error('This is not an Analysis JSON file'); toast('This Analysis JSON has no original GCG: you can view the results but cannot re-analyze'); analyze.loadRecord({ id: null, gcg: gcgText, result: r }); go('#/analyze'); } catch (err) { toast(err.message, 'error'); }
  } });
  el.append(h('div', { class: 'row between wrap gap' }, h('h2', {}, 'Game History'), h('div', { class: 'row gap' }, h('button', { class: 'btn', onClick: () => file.click() }, 'Import GCG'), file, h('button', { class: 'btn ghost', onClick: () => jfile.click() }, 'Open Analysis JSON'), jfile)),
    h('p', { class: 'muted small' }, `Stored in ${await db.storageKind()} in this browser only`),
    games.length ? historyTable(games, el) : h('div', { class: 'card muted' }, 'No analyzed games yet - start from the Analyze page'));
}

/* ---------------------------------------------------------------- Statistics */
export async function stats(el) {
  const games = await db.listGames();
  el.append(h('h2', {}, 'Statistics'));
  if (!games.length) { el.append(h('div', { class: 'card muted' }, 'No data yet - analyze a game first')); return; }
  const names = [...new Set(games.flatMap(g => g.players))].sort();
  const sel = h('select', { class: 'inp', onChange: () => draw() }, ...names.map(n => h('option', { value: n }, n)));
  const out = h('div'); el.append(h('div', { class: 'row gap' }, h('label', {}, 'Player: '), sel), out);
  function draw() {
    clear(out); const me = sel.value;
    const rows = games.filter(g => g.players.includes(me)).sort((a, b) => a.date.localeCompare(b.date)).map(g => { const i = g.players.indexOf(me); return { g, i }; });
    const tot = Object.fromEntries(CLASSES.map(c => [c, 0])); let acc = 0, accN = 0, loss = 0, w = 0;
    rows.forEach(({ g, i }) => { CLASSES.forEach(c => tot[c] += g.counts[i][c]); if (g.accuracy[i] !== null) { acc += g.accuracy[i]; accN++; } loss += g.avgLoss[i] || 0; if (g.winner === me) w++; });
    out.append(h('div', { class: 'grid3' },
      h('div', { class: 'card big' }, h('div', { class: 'muted' }, 'Total games'), h('div', { class: 'num' }, rows.length), h('div', { class: 'muted small' }, `Won ${w} · Lost/tied ${rows.length - w}`)),
      h('div', { class: 'card big' }, h('div', { class: 'muted' }, 'Average accuracy'), h('div', { class: 'num' }, accN ? fmt(acc / accN) + '%' : '–')),
      h('div', { class: 'card big' }, h('div', { class: 'muted' }, 'Average equity loss per move'), h('div', { class: 'num' }, fmt(loss / rows.length)))),
      h('div', { class: 'card' }, h('h3', {}, 'Accuracy over time'), lineChart({ series: [{ name: 'Accuracy', color: 'var(--accent)', points: rows.map(({ g, i }, k) => ({ x: k, y: g.accuracy[i], label: fmt(g.accuracy[i]) + '%' })) }], zero: false })),
      h('div', { class: 'card' }, h('h3', {}, 'Move Quality Distribution (all games)'), stackedBars({ rows: [{ label: me, parts: CLASSES.map(c => ({ name: c, value: tot[c], color: `var(--c-${CLASS_INFO[c].css})` })) }] }),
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
    try { const obj = JSON.parse(await e.target.files[0].text()); if (typeof obj !== 'object' || !Object.keys(obj).length) throw new Error('The file must be a JSON object mapping leave → value'); await db.setPref('leaveTable', obj); await engine.loadLexicon(s.lexicon, obj); toast(`Loaded a leave table with ${Object.keys(obj).length} entries`); nav(); } catch (err) { toast(err.message, 'error'); }
  } });
  el.append(h('h2', {}, 'Settings'), h('div', { class: 'card' },
    field('Lexicon', h('select', { class: 'inp', onChange: (e) => { setSettings({ lexicon: e.target.value }); toast(`Selected ${e.target.value}`); } },
      ...['CSW24', 'CSW21', 'NWL23'].map(n => h('option', { value: n, disabled: !avail[n], selected: s.lexicon === n }, `${n}${avail[n] ? '' : ' - file data/' + n + '.txt not found'}`))),
      'Options without a file are disabled. Put a word list (one word per line) in data/ to enable them'),
    field('Analyze Input Mode', h('select', { class: 'inp', onChange: (e) => setSettings({ inputMode: e.target.value }) }, h('option', { value: 'gcg', selected: s.inputMode === 'gcg' }, 'Classic - Import GCG'), h('option', { value: 'manual', selected: s.inputMode === 'manual' }, 'Easy - enter the game on the board (place tiles yourself)')), 'Which mode the Analyze page opens in (you can also switch on the Analyze page)'),
    field('Evaluation Mode', h('select', { class: 'inp', onChange: (e) => setSettings({ evaluationMode: e.target.value }) }, h('option', { value: 'static', selected: s.evaluationMode === 'static' }, 'Static Evaluation (fast, no Win%)'), h('option', { value: 'simulation', selected: s.evaluationMode === 'simulation' }, 'Simulation + Endgame solver (slower, with Win%)')),
      'Simulation is a ply-limited Monte Carlo that draws the opponent rack from the unseen tiles - Win% is an estimate, not a play-out to the end of the game'),
    field('Analysis Depth (plies, Simulation)', h('select', { class: 'inp', onChange: (e) => setSettings({ analysisDepth: +e.target.value }) }, ...[2, 3].map(d => h('option', { value: d, selected: s.analysisDepth === d }, d)))),
    field('Simulation Count (trials per candidate)', num('simulationCount', 10, 1000, 10)), field('Top Candidate Count', num('topCandidates', 3, 30)),
    field('Endgame depth (plies)', num('endgameDepth', 2, 8)),
    field('Equity Loss thresholds (points)', h('div', { class: 'row gap wrap' }, ...['best', 'excellent', 'good', 'inaccuracy', 'mistake'].map(k => h('label', { class: 'small' }, `${k} ≤ `, thr(k)))), 'Above the Mistake limit = Blunder'),
    field('Accuracy τ', num('accuracyTau', 5, 500, 5), 'per-move accuracy = 100·exp(−loss/τ)'),
    h('div', { class: 'row gap wrap' }, chk('showWinProbability', 'Show Win Probability'), chk('showEquity', 'Show Equity'), h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: s.theme === 'light', onChange: (e) => setSettings({ theme: e.target.checked ? 'light' : 'dark' }) }), 'Light mode')),
    h('div', { class: 'row gap' }, h('button', { class: 'btn ghost', onClick: () => { setSettings(structuredClone(DEFAULT_SETTINGS)); nav(); } }, 'Reset to defaults'))),
    h('div', { class: 'card' }, h('h3', {}, 'Leave table'),
      h('p', {}, 'Status: ', h('b', {}, st.leaveSource === 'table' ? 'Trained leave table (uploaded)' : 'No self-play trained leave table - using the heuristic values'), ' ', h('span', { class: 'muted small' }, st.leave)),
      h('p', { class: 'muted small' }, 'Upload JSON shaped like {"AERST": 12.3, "?": 25.1, …} (key = the leave letters sorted A-Z, with blanks written as ? at the end) to replace the heuristic'),
      h('div', { class: 'row gap' }, h('button', { class: 'btn', onClick: () => leaveFile.click() }, 'Upload leave table'), leaveFile,
        h('button', { class: 'btn ghost', onClick: async () => { await db.delPref('leaveTable'); await engine.loadLexicon(s.lexicon, null); toast('Back to the heuristic'); nav(); } }, 'Use heuristic'))),
    h('div', { class: 'card' }, h('h3', {}, 'Browser data'), h('p', { class: 'muted' }, `Game History: ${await db.storageKind()}`)));
}
