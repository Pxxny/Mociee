// Runs the engine off the UI thread. Messages in: init / analyze / cancel / lookup / game* / check / position.
import { Lexicon } from '../engine/lexicon.js';
import { analyzeGame, analyzePosition } from '../engine/review.js';
import { LeaveModel } from '../engine/leave.js';
import { GameState } from '../engine/game.js';

let lex = null, leave = new LeaveModel(), cancelled = false, game = null;
const post = (m) => self.postMessage(m);
const need = () => { if (!lex) throw new Error('Lexicon not loaded'); };

self.onmessage = async (e) => {
  const m = e.data;
  try {
    switch (m.type) {
      case 'init': {
        const t0 = performance.now();
        const res = await fetch(m.url);
        if (!res.ok) throw new Error(`Lexicon ${m.name} not found (${res.status})`);
        lex = Lexicon.fromText(m.name, await res.text());
        leave = m.leaveTable ? LeaveModel.withTable(m.leaveTable, 'uploaded') : new LeaveModel();
        post({ type: 'ready', id: m.id, name: m.name, size: lex.size, nodes: lex.nodeCount, ms: Math.round(performance.now() - t0), leave: leave.description, leaveSource: leave.source });
        break;
      }
      case 'cancel': cancelled = true; break;
      case 'analyze': {
        need(); cancelled = false;
        const result = await analyzeGame(m.gcg, lex, {
          settings: m.settings, leave,
          onProgress: ({ done, total, turn }) => post({ type: 'progress', id: m.id, done, total, turn }),
          onStage: (st) => post({ type: 'stage', id: m.id, ...st }),
          shouldCancel: () => cancelled,
        });
        post({ type: 'result', id: m.id, result });
        break;
      }
      case 'lookup': {
        need(); const w = m.word.toUpperCase().replace(/[^A-Z]/g, '');
        post({ type: 'lookup', id: m.id, word: w, valid: lex.hasWord(w), front: lex.frontHooks(w), back: lex.backHooks(w), anagrams: lex.anagrams(w).slice(0, 60), lexicon: lex.name });
        break;
      }
      case 'gnew': need(); game = new GameState({ lex, leave, ...m.options }); post({ type: 'data', id: m.id, data: { ok: true, state: game.snapshot() } }); break;
      case 'gplay': { need(); const r = game.humanPlay(m.placed); post({ type: 'data', id: m.id, data: { ...r, state: game.snapshot() } }); break; }
      case 'gexchange': { const r = game.exchange(game.h, m.tiles); post({ type: 'data', id: m.id, data: { ...r, state: game.snapshot() } }); break; }
      case 'gpass': { const r = game.pass(game.h); post({ type: 'data', id: m.id, data: { ...r, state: game.snapshot() } }); break; }
      case 'gbot': { const r = game.botMove(); post({ type: 'data', id: m.id, data: { ...r, state: game.snapshot() } }); break; }
      case 'gresign': game.resign(game.h); post({ type: 'data', id: m.id, data: { ok: true, state: game.snapshot() } }); break;
      case 'check': { need(); post({ type: 'data', id: m.id, data: { invalid: m.words.filter(w => !lex.hasWord(w)), lexicon: lex.name } }); break; }
      case 'position': { need(); post({ type: 'data', id: m.id, data: analyzePosition(m.rows, m.rack, lex, leave, m.top || 10) }); break; }
      default: throw new Error(`Unknown message ${m.type}`);
    }
  } catch (err) {
    post({ type: 'error', id: m.id, message: String((err && err.message) || err) });
  }
};
