import fs from 'node:fs';
import { Lexicon } from '../src/engine/lexicon.js';
let full = null;
export function fullLexicon() {
  if (!full) full = Lexicon.fromText('CSW24', fs.readFileSync(new URL('../data/CSW24.txt', import.meta.url), 'utf8'));
  return full;
}
export function miniLexicon(letters = 'AEINORSTDLH', maxLen = 6) {
  const re = new RegExp(`^[${letters}]{2,${maxLen}}$`);
  const words = fullLexicon().words.filter(w => re.test(w));
  return Lexicon.fromText('MINI', words.join('\n'));
}
export const place = (b, r, c, word, dir = 'H') => {
  [...word].forEach((ch, i) => b.place(dir === 'H' ? r : r + i, dir === 'H' ? c + i : c, ch.toUpperCase().charCodeAt(0) - 64, ch !== ch.toUpperCase()));
};
