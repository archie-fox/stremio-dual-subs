// Subtitle parsing, timing alignment and merging.

const toMs = (h, m, s, ms) => ((+h * 60 + +m) * 60 + +s) * 1000 + +ms.padEnd(3, '0').slice(0, 3);

const clean = (text) =>
  text
    .replace(/\{[^}]*\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\\[Nn]/g, '\n')
    .split('\n')
    .map((l) => l.trim().replace(/^,+/, ''))
    .filter(Boolean);

export function parseSrt(raw) {
  const cues = [];
  const re = /(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)[^\n]*\n([\s\S]*?)(?=\n\s*\n|\n\d+\s*\n\d+:\d+:\d+|$)/g;
  for (const m of raw.replace(/\r/g, '').matchAll(re)) {
    const lines = clean(m[9]);
    if (lines.length) cues.push({ start: toMs(m[1], m[2], m[3], m[4]), end: toMs(m[5], m[6], m[7], m[8]), lines });
  }
  return cues;
}

export function parseAss(raw) {
  const cues = [];
  const re = /^Dialogue:[^,]*,(\d+):(\d+):(\d+)[.:](\d+),(\d+):(\d+):(\d+)[.:](\d+),(?:[^,]*,){5}(.*)$/gm;
  for (const m of raw.replace(/\r/g, '').matchAll(re)) {
    const lines = clean(m[9]);
    if (lines.length) cues.push({ start: toMs(m[1], m[2], m[3], m[4]), end: toMs(m[5], m[6], m[7], m[8]), lines });
  }
  return cues.sort((a, b) => a.start - b.start);
}

export const parseAny = (raw) => (/^\s*\[Script Info\]|^Dialogue:/m.test(raw) ? parseAss(raw) : parseSrt(raw));

// Share of `moved` cue time that overlaps `ref` cues after applying scale and offset.
function overlapScore(ref, moved, scale, offset) {
  let i = 0, overlap = 0, total = 0;
  for (const c of moved) {
    const s = c.start * scale + offset, e = c.end * scale + offset;
    total += e - s;
    while (i < ref.length && ref[i].end <= s) i++;
    for (let j = i; j < ref.length && ref[j].start < e; j++) overlap += Math.min(e, ref[j].end) - Math.max(s, ref[j].start);
  }
  return total ? overlap / total : 0;
}

// Releases differ by a constant offset and sometimes by frame rate, so search both.
const SCALES = [1, 25 / 23.976, 23.976 / 25, 24 / 23.976, 23.976 / 24, 25 / 24, 24 / 25];

export function align(ref, moved) {
  let best = { score: -1, scale: 1, offset: 0 };
  const scan = (scale, from, to, step) => {
    for (let o = from; o <= to; o += step) {
      const score = overlapScore(ref, moved, scale, o);
      if (score > best.score) best = { score, scale, offset: o };
    }
  };
  for (const scale of SCALES) scan(scale, -90000, 90000, 500);
  scan(best.scale, best.offset - 500, best.offset + 500, 50);
  const { scale, offset } = best;
  return { ...best, cues: moved.map((c) => ({ ...c, start: Math.round(c.start * scale + offset), end: Math.round(c.end * scale + offset) })) };
}

// Top-language cues carry the timing; each bottom cue joins the top cue it overlaps most.
export function merge(top, bottom) {
  const out = top.map((c) => ({ start: c.start, end: c.end, top: c.lines.join(' '), bottom: [] }));
  let i = 0;
  for (const b of bottom) {
    while (i < out.length && out[i].end <= b.start) i++;
    let bestIdx = -1, bestOv = 0;
    for (let j = i; j < out.length && out[j].start < b.end; j++) {
      const ov = Math.min(b.end, out[j].end) - Math.max(b.start, out[j].start);
      if (ov > bestOv) { bestOv = ov; bestIdx = j; }
    }
    if (bestIdx >= 0 && bestOv >= 0.3 * Math.min(b.end - b.start, out[bestIdx].end - out[bestIdx].start)) {
      const o = out[bestIdx];
      // Some Chinese files already carry the English line.
      if (!o.top.toLowerCase().includes(b.lines.join(' ').toLowerCase())) o.bottom.push(b.lines.join(' '));
      o.end = Math.max(o.end, b.end);
    } else {
      out.push({ start: b.start, end: b.end, top: '', bottom: [b.lines.join(' ')] });
    }
  }
  out.sort((a, b) => a.start - b.start);
  for (let k = 0; k < out.length - 1; k++) out[k].end = Math.min(out[k].end, out[k + 1].start);
  return out
    .filter((c) => c.end > c.start)
    .map((c) => ({ start: c.start, end: c.end, lines: [c.top, c.bottom.join(' ')].filter(Boolean) }));
}

const stamp = (ms) => {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

export const toSrt = (cues) =>
  cues.map((c, i) => `${i + 1}\n${stamp(Math.max(0, c.start))} --> ${stamp(Math.max(0, c.end))}\n${c.lines.join('\n')}\n`).join('\n');
