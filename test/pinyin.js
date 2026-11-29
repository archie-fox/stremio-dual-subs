// Scores the pinyin line against test/pinyin-cases.js: node test/pinyin.js [-v]
import { toPinyin } from '../lib/pinyin.js';
import { CASES, WORDS } from './pinyin-cases.js';

// The phrase list checks readings, so word spacing is ignored there. WORDS checks the spacing.
const flat = (s) => s.replace(/[ ']/g, '');
const strip = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
let exact = 0, reading = 0;
for (const [zh, want] of CASES) {
  const got = flat(toPinyin(zh));
  if (got === flat(want)) exact++;
  // The same syllables with a different tone mark: a tone slip, not a wrong reading.
  if (strip(got) === strip(flat(want))) reading++;
  if (got !== flat(want) && process.argv.includes('-v')) console.log(`${strip(got) === strip(flat(want)) ? 'tone   ' : 'READING'} ${zh}  got: ${got}  want: ${want}`);
}
console.log(`${CASES.length} phrases: ${exact} exact, ${reading} with the right syllables`);

let spaced = 0;
for (const [zh, want] of WORDS) {
  const got = toPinyin(zh);
  if (got === want) spaced++;
  else if (process.argv.includes('-v')) console.log(`SPACING ${zh}  got: ${got}  want: ${want}`);
}
console.log(`${WORDS.length} lines: ${spaced} with the right word spacing`);
if (exact !== CASES.length || spaced !== WORDS.length) process.exitCode = 1;
