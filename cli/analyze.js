// CLI wrapper: node cli/analyze.js game.gcg [--sim] [--json out.json]
import fs from 'node:fs';
import { Lexicon } from '../src/engine/lexicon.js';
import { analyzeGame } from '../src/engine/review.js';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
if (!file) { console.error('usage: node cli/analyze.js game.gcg [--sim] [--json out.json]'); process.exit(1); }
const lexName = 'CSW24';
const lex = Lexicon.fromText(lexName, fs.readFileSync(new URL(`../data/${lexName}.txt`, import.meta.url), 'utf8'));
const settings = args.includes('--sim') ? { evaluationMode: 'simulation' } : {};
const t0 = Date.now();
const res = await analyzeGame(fs.readFileSync(file, 'utf8'), lex, { settings, onProgress: ({ done, total }) => process.stderr.write(`\r${done}/${total}`) });
process.stderr.write('\n');
for (const t of res.turns) {
  const a = t.analysis, who = res.meta.players[t.player]?.name;
  if (!a || a.status !== 'done') { console.log(`${String(t.idx + 1).padStart(2)} ${who}: skipped (${a?.reason})`); continue; }
  console.log(`${String(t.idx + 1).padStart(2)} ${who.padEnd(14)} ${a.actual.word.padEnd(12)} ${String(a.actual.score).padStart(3)}  best ${a.best.word.padEnd(12)} ${String(a.best.score).padStart(3)}  loss ${String(a.loss).padStart(6)}  ${a.classification}`);
}
console.log(JSON.stringify(res.summary.final.map(f => ({ acc: f.accuracy, loss: f.avgLoss, c: f.counts })), null, 0));
if (res.warnings.length) console.log('warnings:', res.warnings);
const j = args.indexOf('--json'); if (j >= 0) fs.writeFileSync(args[j + 1], JSON.stringify(res));
console.log(`done in ${Date.now() - t0} ms; leave model: ${res.leaveModel}`);
