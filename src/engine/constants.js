// Core constants for English Scrabble (CSW/NWL share distribution and tile values).
export const SIZE = 15;
export const CENTER = 7;
export const ENGINE_VERSION = '1.0.0';
export const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const BLANK = 26; // rack-count index for the blank tile

const DIST = { A: 9, B: 2, C: 2, D: 4, E: 12, F: 2, G: 3, H: 2, I: 9, J: 1, K: 1, L: 4, M: 2, N: 6, O: 8, P: 2, Q: 1, R: 6, S: 4, T: 6, U: 4, V: 2, W: 2, X: 1, Y: 2, Z: 1 };
const VALS = { A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5, L: 1, M: 3, N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10 };

/** Number of each tile in the bag, index 0..25 = A..Z, 26 = blank. Total 100. */
export const TILE_COUNTS = Int8Array.from([...ALPHABET].map(l => DIST[l]).concat([2]));
/** Point value per tile, index 0..25 = A..Z, 26 = blank (0). */
export const TILE_VALUES = Int8Array.from([...ALPHABET].map(l => VALS[l]).concat([0]));
export const VOWELS = new Set([0, 4, 8, 14, 20]); // A E I O U

// Premium layout. T=TW D=DW t=TL d=DL
const ROWS_TOP = [
  'T..d...T...d..T',
  '.D...t...t...D.',
  '..D...d.d...D..',
  'd..D...d...D..d',
  '....D.....D....',
  '.t...t...t...t.',
  '..d...d.d...d..',
  'T..d...D...d..T',
];
const ROWS = [...ROWS_TOP, ...ROWS_TOP.slice(0, 7).reverse()];
/** 0 none, 1 DL, 2 TL, 3 DW, 4 TW  (row-major 15x15) */
export const PREMIUM = new Uint8Array(SIZE * SIZE);
ROWS.forEach((row, r) => [...row].forEach((ch, c) => {
  PREMIUM[r * SIZE + c] = ch === 'd' ? 1 : ch === 't' ? 2 : ch === 'D' ? 3 : ch === 'T' ? 4 : 0;
}));
export const PREMIUM_NAMES = ['', 'DL', 'TL', 'DW', 'TW'];

export const DEFAULT_SETTINGS = {
  lexicon: 'CSW24',
  evaluationMode: 'static',      // 'static' | 'simulation'
  topCandidates: 10,             // candidates simulated (simulation mode)
  simulationCount: 50,           // iterations per candidate
  analysisDepth: 2,              // simulation plies (2 or 3)
  endgameDepth: 4,
  endgameBreadth: 7,
  showWinProbability: true,
  showEquity: true,
  theme: 'dark',
  inputMode: 'gcg',              // Analyze page: 'gcg' | 'manual' (place tiles on a board)
  // equity-loss thresholds (points). loss <= value -> class
  thresholds: { best: 0.05, excellent: 2, good: 5, inaccuracy: 12, mistake: 25 },
  accuracyTau: 45,               // move accuracy = 100 * exp(-loss / tau)
  seed: 12345,
};

export const CLASSES = ['Best', 'Excellent', 'Good', 'Inaccuracy', 'Mistake', 'Blunder'];
