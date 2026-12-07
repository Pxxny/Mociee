import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { explainMove, leaveTraits } from '../src/engine/explain.js';
import { analyzeGame } from '../src/engine/review.js';
import { fullLexicon } from './helpers.js';

test('leaveTraits describes rack balance in plain terms', () => {
  assert.ok(leaveTraits('AAEIU').bad.some(t => /vowel/.test(t)));
  assert.ok(leaveTraits('AAEIU').bad.some(t => /duplicate A/.test(t)));
  assert.ok(leaveTraits('QT').bad.some(t => /Q without a U/.test(t)));
  assert.ok(leaveTraits('?S').good.length === 2);
  assert.equal(leaveTraits('').n, 0);
});

test('explainMove: every analysed turn gets a consistent explanation', async () => {
  const gcg = fs.readFileSync(new URL('../samples/selfplay-sample.gcg', import.meta.url), 'utf8');
  const r = await analyzeGame(gcg, fullLexicon());
  let notBest = 0;
  for (const t of r.turns) {
    const e = explainMove(t);
    if (t.analysis.status !== 'done') { assert.equal(e, null); continue; }
    assert.ok(e.headline.length > 0); assert.ok(e.points.length >= 1);
    for (const p of e.points) assert.ok(['bad', 'good', 'info'].includes(p.kind) && p.text.length > 5 && !/undefined|NaN/.test(p.text), p.text);
    if (t.analysis.loss > 0.05) { notBest++; assert.ok(/cost about/.test(e.lead)); assert.ok(e.points.some(p => /Rank: #\d+/.test(p.text))); }
    else assert.ok(e.points[0].kind === 'good');
  }
  assert.ok(notBest > 0, 'sample should contain at least one non-best move');
});

test('explainMove: numbers in the text come from the analysis (score gap)', () => {
  const t = { kind: 'play', analysis: { status: 'done', classification: 'Mistake', loss: 15, bag: 40, legalPlays: 100, rank: 9, winPct: null, bestWinPct: null,
    actual: { type: 'play', word: 'ZAX', pos: '8D', score: 20, leave: 'AAEIU', leaveValue: -9, used: 'ZX' }, best: { type: 'play', word: 'QUARTZ', pos: '8A', score: 30, leave: 'ES', leaveValue: 10, used: 'QUARTZ' } } };
  const e = explainMove(t);
  assert.ok(e.points.some(p => /10 more points/.test(p.text)));
  assert.ok(e.points.some(p => /19 points less|19 points/.test(p.text)));
  assert.ok(e.points.some(p => /only vowels/.test(p.text)));
  assert.equal(explainMove({ analysis: { status: 'skipped' } }), null);
});
