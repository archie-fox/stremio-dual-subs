// Scores the pinyin line against test/pinyin-cases.js: node test/pinyin.js [-v]
import { toPinyin } from '../lib/pinyin.js';
import { CASES } from './pinyin-cases.js';

const strip = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
let exact = 0, reading = 0;
for (const [zh, want] of CASES) {
  const got = toPinyin(zh);
  if (got === want) exact++;
  // The same syllables with a different tone mark: a tone slip, not a wrong reading.
  if (strip(got) === strip(want)) reading++;
  if (got !== want && process.argv.includes('-v')) console.log(`${strip(got) === strip(want) ? 'tone   ' : 'READING'} ${zh}  got: ${got}  want: ${want}`);
}
console.log(`${CASES.length} phrases: ${exact} exact, ${reading} with the right syllables`);
