// Plain-English explanation of why a move was (or was not) the best choice.
// Pure function of one analysed turn: no engine calls, no invented numbers - every statement is derived from
// fields the engine already produced (scores, leaves, equity, rank, bag size, missed bingo, win%).

const VOWELS = new Set('AEIOU');
const CLUNKY = new Set('VWUQ'.split(''));
const r1 = (x) => Math.round(x * 10) / 10;
const pts = (n) => `${r1(Math.abs(n))} point${Math.abs(r1(n)) === 1 ? '' : 's'}`;

/** Describes the tiles kept on the rack in everyday terms. */
export function leaveTraits(leave) {
  const L = (leave || '').toUpperCase().split('');
  const bad = [], good = [];
  const letters = L.filter(c => c !== '?');
  const vowels = letters.filter(c => VOWELS.has(c)).length, cons = letters.length - vowels;
  const count = {}; for (const c of letters) count[c] = (count[c] || 0) + 1;
  const dupes = Object.keys(count).filter(c => count[c] > 1);
  if (!L.length) return { text: 'nothing (you drew a whole new rack)', bad, good, n: 0 };
  if (L.includes('?')) good.push('keeps the blank, the most flexible tile');
  if (L.includes('S')) good.push('keeps an S, which hooks onto many words');
  if (letters.includes('X') || letters.includes('Z') || letters.includes('J')) good.push('keeps a high-scoring tile (J, X or Z)');
  if (letters.length >= 3 && vowels === 0) bad.push('has no vowels, so it is hard to form words');
  else if (letters.length >= 3 && cons === 0) bad.push('has only vowels, so it is hard to form words');
  else if (letters.length >= 4 && vowels >= Math.ceil(letters.length * 0.75)) bad.push(`is vowel-heavy (${vowels} of ${letters.length} tiles)`);
  else if (letters.length >= 4 && cons >= Math.ceil(letters.length * 0.8)) bad.push(`is consonant-heavy (${cons} of ${letters.length} tiles)`);
  if (dupes.length) bad.push(`has a duplicate ${dupes.join(' and ')}, and doubled tiles rarely work well together`);
  if (letters.includes('Q') && !letters.includes('U') && !L.includes('?')) bad.push('keeps the Q without a U');
  const clunk = [...new Set(letters.filter(c => CLUNKY.has(c) && c !== 'Q'))];
  if (clunk.length) bad.push(`keeps awkward letter${clunk.length > 1 ? 's' : ''} ${clunk.join(', ')}`);
  if (!bad.length && letters.length >= 3 && vowels > 0 && cons > 0) good.push('is a balanced mix of vowels and consonants');
  return { text: leave.toUpperCase().replace(/\?/g, '_'), bad, good, n: L.length };
}

const moveName = (m) => m.type === 'play' ? `${m.word.toUpperCase()}${m.pos ? ' at ' + m.pos : ''}` : m.type === 'exchange' ? `exchanging ${m.exchanged}` : m.type === 'phony' ? `${(m.word || '').toUpperCase()} (invalid)` : 'passing';

const HEADLINE = {
  Best: 'This was the best move.',
  Excellent: 'An excellent move - practically as good as the best one.',
  Good: 'A good move, but a better one existed.',
  Inaccuracy: 'A small slip: this move was noticeably weaker than the best.',
  Mistake: 'This move was a mistake: it gave up a lot of value.',
  Blunder: 'This move was a blunder: it threw away a large amount of value.',
};

/**
 * @returns {{tone:string, headline:string, lead:string, points:{kind:'bad'|'good'|'info', text:string}[], tip:string|null} | null}
 */
export function explainMove(turn) {
  const a = turn?.analysis; if (!a || a.status !== 'done') return null;
  const { actual: A, best: B } = a;
  const cls = a.classification;
  const same = A.type === B.type && A.word === B.word && A.pos === B.pos;
  const points = []; let tip = null;
  const lossTxt = a.loss > 0.05 ? `Compared with ${moveName(B)}, it cost about ${pts(a.loss)} of overall value (the engine adds the score you get now to the quality of the tiles you keep).` : '';

  if (turn.phony) {
    points.push({ kind: 'bad', text: `${(turn.word || '').toUpperCase()} is not a valid word in this lexicon, so it was challenged off: you scored nothing and lost the turn.` });
    points.push({ kind: 'info', text: `The best valid move was ${moveName(B)} for ${B.score} points.` });
    return { tone: cls, headline: 'This play was not a word.', lead: lossTxt, points, tip: 'Only play words you are sure about; a failed play costs your whole turn.' };
  }
  if (same || a.loss <= 0.05) {
    points.push({ kind: 'good', text: `${moveName(A)} scored ${A.score} points${A.leave ? ` and kept ${leaveTraits(A.leave).text}` : ''}, the best combination of points now and tiles for later among ${a.legalPlays + 2} options.` });
    if (A.bingo) points.push({ kind: 'good', text: 'It used all seven tiles (a bingo, +50).' });
    return { tone: cls, headline: HEADLINE.Best, lead: '', points, tip: null };
  }

  // 1. points scored now
  const ds = B.score - A.score;
  if (ds > 0) points.push({ kind: 'bad', text: `The best move scored ${ds} more point${ds === 1 ? '' : 's'} right away (${B.score} vs ${A.score}).` });
  else if (ds < 0) points.push({ kind: 'info', text: `Your move actually scored ${-ds} more point${ds === -1 ? '' : 's'} (${A.score} vs ${B.score}), but score is only half the story.` });
  else points.push({ kind: 'info', text: `Both moves score ${A.score} points, so the difference is in what happens next.` });

  // 2. what was left on the rack
  if (a.bag > 0 || A.type !== 'play' || B.type !== 'play') {
    const ta = leaveTraits(A.leave), tb = leaveTraits(B.leave);
    const dl = (B.leaveValue ?? 0) - (A.leaveValue ?? 0);
    if (a.bag > 0 && Math.abs(dl) >= 1) {
      if (dl > 0) {
        points.push({ kind: 'bad', text: `The tiles you kept (${ta.text || 'none'}) were worth ${pts(dl)} less than what the best move keeps (${tb.text || 'none'}).` });
        for (const t of ta.bad) points.push({ kind: 'bad', text: `Your leave ${t}.` });
        for (const t of tb.good) points.push({ kind: 'info', text: `The best move's leave ${t}.` });
      } else {
        points.push({ kind: 'info', text: `Your leave (${ta.text || 'none'}) was actually better than the best move's, by ${pts(dl)}.` });
      }
    }
    const spent = (A.used || '').split('').filter(c => c === '?' || c === 'S');
    if (A.type === 'play' && spent.length && a.bag > 0 && ds > 0 && A.score < 40) {
      points.push({ kind: 'bad', text: `You spent ${spent.includes('?') ? 'a blank' : 'an S'} for only ${A.score} points. Those tiles are worth far more when saved for a bingo or a big hook.` });
      tip = 'Save blanks and S tiles for high-scoring plays.';
    }
    if (!tip && ta.bad.length && dl > 0) tip = 'Try to keep a balanced rack (about 3 consonants for every 2 vowels) and avoid duplicates.';
  }

  // 3. missed bingo / exchange / pass
  if (a.bingoMissed && a.bestBingo) { points.push({ kind: 'bad', text: `A bingo was available: ${a.bestBingo.word.toUpperCase()} at ${a.bestBingo.pos} for ${a.bestBingo.score} points (bingos add a 50-point bonus).` }); tip = 'When your rack has 7 good tiles, scan for a 7-letter or 8-letter word before settling for a small play.'; }
  if (A.type === 'pass' && B.type === 'play') { points.push({ kind: 'bad', text: `Passing scores 0, but a legal play for ${B.score} points existed.` }); tip = 'Passing is almost never right unless no play is possible.'; }
  if (A.type === 'exchange' && B.type === 'play') { points.push({ kind: 'bad', text: `Exchanging scores 0 and gives up your turn, while ${moveName(B)} scored ${B.score}.` }); tip = tip || 'Exchange only when your rack has no good play and little potential.'; }
  if (A.type === 'play' && B.type === 'exchange') { points.push({ kind: 'bad', text: `Your rack had so little potential that the engine preferred exchanging tiles over scoring ${A.score} points.` }); tip = tip || 'A weak play that keeps a bad rack can be worse than throwing tiles back.'; }

  // 4. endgame
  if (a.bag === 0) {
    const da = (B.adj ?? 0) - (A.adj ?? 0);
    if (Math.abs(da) >= 1) { points.push({ kind: da > 0 ? 'bad' : 'info', text: da > 0 ? `The bag is empty, so the end of the game matters: the best move leaves you in a better position to go out first or avoid being stuck with tiles (${pts(da)} better).` : `The bag is empty and your move handled the endgame ${pts(da)} better.` }); }
    tip = tip || 'With an empty bag, count the opponent\'s tiles and plan how to go out first.';
  }

  // 5. simulated win chance
  if (a.winPct !== null && a.bestWinPct !== null && a.bestWinPct - a.winPct >= 1) points.push({ kind: 'bad', text: `Simulation estimates your win chance fell from ${r1(a.bestWinPct)}% (best move) to ${r1(a.winPct)}% (this move).` });

  points.push({ kind: 'info', text: `Rank: #${a.rank} out of ${a.legalPlays + 2} possible options.` });
  return { tone: cls, headline: HEADLINE[cls] || '', lead: lossTxt, points, tip };
}
