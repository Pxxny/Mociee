# Scrabble Analyzer

Chess.com-style game review for Scrabble: import a GCG, replay every turn on a real board, let the engine find the best
move, measure equity loss, classify each move (Best → Blunder), and summarise accuracy for both players.

## Quick start
```bash
npm start            # http://localhost:5173  (dev server, no install needed)
npm test             # 44 unit/property tests (node:test)
npm run build        # copies the runtime into dist/   ->  npm run preview
npm run analyze -- samples/selfplay-sample.gcg [--sim] [--json out.json]   # CLI review
npm run sample -- 7 samples/new.gcg          # generate a legal self-play game
```
Requirements: Node ≥ 18 and a modern browser (module Web Workers, IndexedDB). Open the app through the server, not `file://`.

### Why not React / Vite / Tailwind / Zustand / Recharts?
The build environment had no network access for `npm install`, so the app is dependency-free: plain ES modules, a small DOM
helper (`src/ui/dom.js`), hand-written SVG charts and CSS. Nothing in the engine depends on the UI, so a React/Vite port only
needs to replace `src/ui/*`. Types are expressed as JSDoc rather than TypeScript for the same reason.

## Play vs Bot
`#/play`: play a real game on the 15x15 board against a bot (Easy / Medium / Strong; all use the same move generator and equity as the
analyzer). Click a rack tile, then a board square (blank: pick its letter). The live preview shows score and words; words not in the
lexicon are rejected on submit (no challenge system). Exchange, pass and resign are supported; the game ends when a player goes out
or after six scoreless turns, with standard end-of-game scoring. A finished game exports a GCG and one click sends it to the full
review ("Analyze this game"), and it is saved to Game History.

## Analyze input modes
Settings → *Analyze Input Mode* (also a switch at the top of the Analyze page):
* **GCG (original)** - paste or choose a `.gcg` file.
* **Manual (easy)** - enter the game turn by turn: type that turn's rack, place tiles on the board, *Add move* (pass/exchange too,
  undo supported). It builds a GCG internally (Export GCG available) and runs the same analysis. The same screen has
  *Find best moves* for the current board + rack (static equity, click a row to preview it on the board).

## Structure
```
index.html, styles.css
src/engine/   constants, lexicon (compact trie), board, scoring, movegen, leave, equity, gcg, sim, endgame, review, game (playable state + bots)
src/worker/   analysis.worker.js  - runs the engine off the UI thread (progress + cancel + word lookup)
src/ui/       engine-client.js (adapter), analyze.js, manual.js, play.js, editor.js, pages.js (home/history/stats/settings), board-view, charts, db (IndexedDB), store
server/serve.js, scripts/ (build, sample game generator), cli/analyze.js, tests/, samples/, data/CSW24.txt
```

## Engine
* **Lexicon**: `data/CSW24.txt` (280,886 words) is loaded into a rank/popcount trie (615k nodes, ~0.3 s). CSW21 / NWL23 are
  offered in Settings only if `data/CSW21.txt` / `data/NWL23.txt` exist.
* **Move generation**: Appel-Jacobson (anchors, left-part, extend-right, cross-checks) on the trie, horizontal + vertical via
  board transposition, blanks, bingo +50, cross-word scoring. It is verified against an independent dictionary-driven brute force
  and against a separate scorer (`tests/movegen.test.js`). A GADDAG is not used; the trie is about 5 ms per position.
* **Static equity** = score + leave value + endgame adjustment (bag empty: +2× opponent rack when going out, −stuck tile value otherwise).
  Exchanges (best kept leave, only with ≥ 7 tiles in the bag) and passes are candidates too.
* **Leave values**: **no self-play-trained leave table is shipped.** A documented heuristic is used (single-tile values, duplicate
  penalty, vowel/consonant balance, blank/S/Q-U) and the UI says so everywhere. To use trained values upload JSON
  `{"AERST": 12.3, "?": 25.1}` (letters sorted A-Z, blank `?` last) in Settings → Leave table.
* **Simulation** (Evaluation Mode = Simulation): opponent racks sampled from unseen tiles, 2–3 plies, common random numbers,
  statistical pruning, seeded (reproducible). Win% is a *ply-limited estimate* (lead + simulated spread + horizon leave value > 0),
  not a full playout. In Static mode win probability is shown as "n/a", never invented.
* **Endgame**: empty bag ⇒ opponent rack is known exactly ⇒ depth-limited alpha-beta negamax (breadth/depth/node budget configurable;
  flagged "approximate" when the limit is hit).
* **Adapter**: `src/ui/engine-client.js` is the only place the UI touches the engine. To use Macondo/MAGPIE implement the same
  functions (`loadLexicon`, `analyze`, `cancel`, `lookup`) against an HTTP/CLI wrapper and return the same result JSON.

## Review UI

- **Summary** tab: accuracy rings are colour-banded (Great >= 90%, Good 80-89, Fair 65-79, Weak 50-64, Poor < 50) with a legend; every move class shows its count and share of moves; charts show a hover crosshair + tooltip (turn, each player value, the move played and its rating) and clicking a point opens that turn.
- **Move** tab: a plain-English "Why this move was not the best" card (`src/engine/explain.js`) built only from engine output: points gap, tiles kept (vowel/consonant balance, duplicates, S/blank spent), missed bingo, endgame and win-chance effects, plus a one-line lesson.
- The whole interface is in English.

## Rust / WebAssembly engine (optional)

`engine-rs/` is a dependency-free Rust port of the core (lexicon trie, move generator, scoring, leaves, static equity, GCG replay, static review).
Scope: **Core + Static Review**. Simulation (Monte Carlo) and Endgame still run in JavaScript.

- Native parity: `npm run test:rust` builds the native binary and deep-compares its per-turn output to the JS engine (identical results).
- Build the WASM: `rustup target add wasm32-unknown-unknown && npm run build:wasm` -> writes `src/wasm/scrabble_engine.wasm`.
  Commit that file so Vercel serves it (Vercel does not run cargo).
- At startup the worker tries to load the .wasm. It is used for static review with heuristic leaves; otherwise (file missing, simulation mode,
  uploaded leave table, or any WASM error) it falls back to the JS engine automatically. The Analyze page shows which engine is active.
- `tests/wasm-real.test.js` runs the real compiled .wasm against the JS engine (identical results on the sample games).

## GCG support
Players (`#player1 nick Name`), plays (`8D WORD`, `D8 WORD`, through tiles as `.` or `(AB)`, lowercase = blank), exchanges (`-ABC`),
passes, lost challenges (`--`, removes the phony), `(challenge)`, `(time)`, end-rack lines, `« »` wrappers. Each play is re-scored by the
rules and compared with the GCG (the brief's `RETAINS 8D +68` is flagged: the rules give 66). Not analysable (reported in the UI):
exchanges that give only a count, turns without a rack, and everything after an illegal play.

## Known limitations (be aware)
* Equity quality is bounded by the heuristic leave values and the absence of board-vulnerability (defence) modelling; classifications
  from Static mode are indicative, not Macondo-grade. Simulation improves this but is ply-limited.
* Opponent-rack inference from previous plays is not implemented (racks are sampled uniformly from unseen tiles).
* Word definitions are unavailable (the lexicon file has words only); anagrams and hooks work.
* Bots do not bluff/challenge and never play phonies; the Strong bot is the same static-equity player the analyzer uses, so it is strong but not a Macondo-level simulator. Analysis of a long game in Simulation mode takes minutes (runs in a worker, cancellable).
* Settings are stored in `localStorage`, history in IndexedDB (browser-local).
