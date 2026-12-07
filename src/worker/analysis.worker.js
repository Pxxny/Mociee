// Runs the engine off the UI thread. Messages in: init / analyze / cancel / lookup.
import { Lexicon } from '../engine/lexicon.js';
import { analyzeGame } from '../engine/review.js';
import { LeaveModel } from '../engine/leave.js';

let lex = null, leave = new LeaveModel(), cancelled = false;
const post = (m) => self.postMessage(m);

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      const t0 = performance.now();
      const res = await fetch(m.url);
      if (!res.ok) throw new Error(`Lexicon ${m.name} not found (${res.status})`);
      lex = Lexicon.fromText(m.name, await res.text());
      leave = m.leaveTable ? LeaveModel.withTable(m.leaveTable, 'uploaded') : new LeaveModel();
      post({ type: 'ready', id: m.id, name: m.name, size: lex.size, nodes: lex.nodeCount, ms: Math.round(performance.now() - t0), leave: leave.description, leaveSource: leave.source });
    } else if (m.type === 'cancel') {
      cancelled = true;
    } else if (m.type === 'analyze') {
      if (!lex) throw new Error('Lexicon not loaded');
      cancelled = false;
      const result = await analyzeGame(m.gcg, lex, {
        settings: m.settings, leave,
        onProgress: ({ done, total, turn }) => post({ type: 'progress', id: m.id, done, total, turn }),
        shouldCancel: () => cancelled,
      });
      post({ type: 'result', id: m.id, result });
    } else if (m.type === 'lookup') {
      if (!lex) throw new Error('Lexicon not loaded');
      const w = m.word.toUpperCase().replace(/[^A-Z]/g, '');
      post({ type: 'lookup', id: m.id, word: w, valid: lex.hasWord(w), front: lex.frontHooks(w), back: lex.backHooks(w), anagrams: lex.anagrams(w).slice(0, 60), lexicon: lex.name });
    }
  } catch (err) {
    post({ type: 'error', id: m.id, message: String(err && err.message || err) });
  }
};
