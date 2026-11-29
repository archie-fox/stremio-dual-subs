// Offline checks of the timing and merging code: node test/unit.js
import assert from 'node:assert/strict';
import { parseSrt, parseAny, align, syncToEvents, widthMatch, merge, toSrt } from '../lib/subs.js';
import { showEvents } from '../lib/mkv.js';
import { toSimplified } from '../lib/pinyin.js';

const cue = (start, text, length = 2000) => ({ start, end: start + length, lines: [text] });
// Irregular gaps, as in real dialogue, so that only one offset lines the files up.
const times = Array.from({ length: 120 }, (_, i) => 10000 + i * 4000 + ((i * 7919) % 2600));
const english = times.map((t, i) => cue(t, `line ${i}`));

// A file that starts 24.5 s early is moved back onto the reference.
const early = english.map((c) => ({ ...c, start: c.start - 24500, end: c.end - 24500 }));
const aligned = align(english, early);
assert.equal(aligned.offset, 24500);
assert.ok(aligned.score > 0.99);

// A file made for a 25 fps copy is stretched to 23.976 fps.
const fast = english.map((c) => ({ ...c, start: Math.round(c.start * 23.976 / 25), end: Math.round(c.end * 23.976 / 25) }));
assert.ok(Math.abs(align(english, fast).scale - 25 / 23.976) < 1e-9);

// Syncing to the times at which a video's own subtitle lines appear.
const sync = syncToEvents(times.map((t) => t + 22900), english);
assert.equal(sync.offset, 22900);
assert.ok(sync.hit > 0.99);

// Each English line joins the Chinese line it overlaps.
const chinese = times.map((t, i) => cue(t + 150, `行 ${i}`));
const merged = merge(chinese, english);
assert.equal(merged.length, 120);
assert.deepEqual(merged[3].lines, ['行 3', 'line 3']);

// SRT in and out, with promo lines dropped.
const srt = toSrt(merged.slice(0, 2));
assert.equal(parseSrt(srt).length, 2);
assert.equal(parseAny(`${srt}\n3\n00:20:00,000 --> 00:20:02,000\nDownloaded from www.example.com\n`).length, 2);

// "Show" and "clear" events alternate, a long gap restarts the pattern, and a clear that is
// followed at once by the next line is recognised as a clear.
const events = [1000, 3000, 20000, 22000, 22040, 24000, 40000].map((t) => ({ t }));
assert.deepEqual(showEvents(events).map((e) => e.t), [1000, 20000, 22040, 40000]);

// Line widths that follow text length correlate strongly. Unrelated ones do not.
const samples = chinese.slice(0, 20).map((c, i) => ({ t: c.start, width: 100 + i * 37 }));
const same = chinese.map((c, i) => ({ ...c, lines: ['字'.repeat(3 + i)] }));
const other = chinese.map((c, i) => ({ ...c, lines: ['字'.repeat(3 + ((i * 7) % 11))] }));
assert.ok(widthMatch(samples, same).r > 0.99);
assert.ok(widthMatch(samples, other).r < 0.6);

assert.equal(toSimplified('這是頭髮，聽著'), '这是头发，听着');
console.log('unit tests passed');
