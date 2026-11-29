// Reads a Matroska file's track list and subtitle timing over HTTP range requests,
// without downloading the video. A few hundred kilobytes are fetched in total.
import { inflateSync, constants } from 'node:zlib';

const HEADERS = { 'User-Agent': 'Mozilla/5.0' };
const ID = {
  Segment: 0x18538067, SeekHead: 0x114d9b74, SeekID: 0x53ab, SeekPos: 0x53ac, Info: 0x1549a966, TimecodeScale: 0x2ad7b1,
  Duration: 0x4489, Tracks: 0x1654ae6b, TrackEntry: 0xae, TrackNumber: 0xd7, TrackType: 0x83, CodecID: 0x86, Name: 0x536e,
  Language: 0x22b59c, Cues: 0x1c53bb6b, CuePoint: 0xbb, CueTime: 0xb3, CueTrackPositions: 0xb7, CueTrack: 0xf7,
  CueClusterPosition: 0xf1, CueRelativePosition: 0xf0, BlockGroup: 0xa0, Block: 0xa1,
};
const SUBTITLE = 0x11;
const MAX_CUES = 6 << 20;

// fetch drops the Range header on a cross-origin redirect, so redirects are followed by hand.
async function resolve(url) {
  for (let i = 0; i < 6; i++) {
    const res = await fetch(url, { headers: { ...HEADERS, Range: 'bytes=0-0' }, redirect: 'manual', signal: AbortSignal.timeout(20000) });
    const next = res.headers.get('location');
    if (!next) {
      // Not a redirect, so this is the file itself. Leave the answer unread.
      await res.body?.cancel().catch(() => {});
      return url;
    }
    await res.body?.cancel().catch(() => {});
    url = new URL(next, url).href;
  }
  throw new Error('too many redirects');
}

// The file host refuses many parallel connections (ten work, sixty do not), so range reads queue here.
const MAX_PARALLEL = 10;
let active = 0;
const waiting = [];
async function range(url, start, length) {
  if (active >= MAX_PARALLEL) await new Promise((go) => waiting.push(go));
  active++;
  try {
    const res = await fetch(url, { headers: { ...HEADERS, Range: `bytes=${start}-${start + length - 1}` }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (res.status !== 206) throw new Error(`range ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    active--;
    waiting.shift()?.();
  }
}

function vint(buf, pos, keepMarker) {
  const first = buf[pos];
  let len = 1, mask = 0x80;
  while (len <= 8 && !(first & mask)) { len++; mask >>= 1; }
  let val = BigInt(keepMarker ? first : first & (mask - 1));
  for (let i = 1; i < len; i++) val = (val << 8n) | BigInt(buf[pos + i] ?? 0);
  return { val: Number(val), len };
}

function* elements(buf, pos, end) {
  while (pos < end - 1) {
    const id = vint(buf, pos, true), size = vint(buf, pos + id.len, false);
    const start = pos + id.len + size.len;
    yield { id: id.val, start, size: size.val };
    pos = start + size.val;
  }
}

const uint = (buf, start, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + buf[start + i]; return v; };
const text = (buf, e) => buf.toString('utf8', e.start, e.start + e.size).replace(/\0+$/, '');
const children = (buf, e) => elements(buf, e.start, Math.min(e.start + e.size, buf.length));

// Returns { url, segment, tracks, events } where events[trackNumber] lists every subtitle
// line of that track as { t: ms, cluster, rel }.
// `size` is the file size in bytes when known. It lets the index, which normally sits at the
// end of the file, be read at the same time as the header.
const TAIL = 1 << 19;
export async function inspect(streamUrl, size = 0) {
  const url = await resolve(streamUrl);
  const tailStart = size > TAIL ? size - TAIL : 0;
  const [head, tail] = await Promise.all([range(url, 0, 1 << 17), tailStart ? range(url, tailStart, TAIL).catch(() => null) : null]);
  const segmentEl = [...elements(head, 0, 64)].find((e) => e.id === ID.Segment);
  if (!segmentEl) throw new Error('not matroska');
  const segment = segmentEl.start;

  const seek = {};
  let scale = 1e6, tracksEl = null;
  for (const el of elements(head, segment, head.length)) {
    if (el.start + el.size > head.length) break;
    if (el.id === ID.SeekHead) {
      for (const s of children(head, el)) {
        let id, pos;
        for (const f of children(head, s)) {
          if (f.id === ID.SeekID) id = uint(head, f.start, f.size);
          if (f.id === ID.SeekPos) pos = uint(head, f.start, f.size);
        }
        seek[id] = pos;
      }
    }
    if (el.id === ID.Info) for (const f of children(head, el)) if (f.id === ID.TimecodeScale) scale = uint(head, f.start, f.size);
    if (el.id === ID.Tracks) tracksEl = el;
  }
  if (!tracksEl) throw new Error('no track list');

  const tracks = [];
  for (const entry of children(head, tracksEl)) {
    if (entry.id !== ID.TrackEntry) continue;
    // Matroska's default language is English when the field is absent.
    const t = { lang: 'eng', name: '' };
    for (const f of children(head, entry)) {
      if (f.id === ID.TrackNumber) t.number = uint(head, f.start, f.size);
      if (f.id === ID.TrackType) t.type = uint(head, f.start, f.size);
      if (f.id === ID.CodecID) t.codec = text(head, f);
      if (f.id === ID.Name) t.name = text(head, f);
      if (f.id === ID.Language) t.lang = text(head, f);
    }
    tracks.push(t);
  }

  const events = {};
  const subtitleTracks = new Set(tracks.filter((t) => t.type === SUBTITLE).map((t) => t.number));
  if (seek[ID.Cues] && subtitleTracks.size) {
    const at = segment + seek[ID.Cues];
    const preloaded = tail && at >= tailStart && at + 16 <= tailStart + tail.length;
    let buf = preloaded ? tail.subarray(at - tailStart) : await range(url, at, 16);
    const id = vint(buf, 0, true), len = vint(buf, id.len, false);
    const need = id.len + len.len + len.val;
    if (buf.length < need && need <= MAX_CUES) buf = await range(url, at, need);
    const cues = buf.subarray(id.len + len.len, need);
    if (id.val === ID.Cues && cues.length === len.val) {
      for (const point of elements(cues, 0, cues.length)) {
        if (point.id !== ID.CuePoint) continue;
        let time = 0;
        for (const f of children(cues, point)) {
          if (f.id === ID.CueTime) time = uint(cues, f.start, f.size);
          if (f.id !== ID.CueTrackPositions) continue;
          const ev = { t: Math.round((time * scale) / 1e6) };
          let track;
          for (const g of children(cues, f)) {
            if (g.id === ID.CueTrack) track = uint(cues, g.start, g.size);
            if (g.id === ID.CueClusterPosition) ev.cluster = uint(cues, g.start, g.size);
            if (g.id === ID.CueRelativePosition) ev.rel = uint(cues, g.start, g.size);
          }
          if (subtitleTracks.has(track)) (events[track] ||= []).push(ev);
        }
      }
    }
  }
  return { url, segment, tracks, events };
}

// Bitmap subtitles (PGS) cannot be read as text, but each line's pixel width is in its header.
// Returns [{ t, width }] for a sample of the track's lines. `starts` are sorted times at which
// lines are expected to begin: a track holds a "show" and a "clear" event per line, and only
// the "show" ones carry a bitmap.
export async function lineWidths(file, trackNumber, starts, samples = 26) {
  const events = (file.events[trackNumber] || []).filter((e) => e.rel !== undefined);
  let i = 0;
  const all = events.filter((e) => {
    while (i < starts.length - 1 && starts[i] < e.t - 250) i++;
    return Math.abs(starts[i] - e.t) <= 250;
  });
  const step = Math.max(1, Math.floor(all.length / samples));
  const todo = all.filter((_, k) => k % step === Math.floor(step / 2)).slice(0, samples);
  const out = [];

  const one = async (ev) => {
    // rel counts from the end of the cluster header, whose length (5 to 12 bytes) is not known
    // without another request. Fetch from the earliest possible spot and find the block start.
    const buf = await range(file.url, file.segment + ev.cluster + 5 + ev.rel, 4096);
    let start = -1, end = 0;
    for (let skip = 0; skip < 8 && start < 0; skip++) {
      const el = elements(buf, skip, buf.length).next().value;
      if (!el) continue;
      let block = el.id === 0xa3 ? el : null;
      if (el.id === ID.BlockGroup) block = [...elements(buf, el.start, Math.min(el.start + el.size, buf.length))].find((g) => g.id === ID.Block);
      if (block && vint(buf, block.start, false).val === trackNumber) { start = block.start; end = Math.min(block.start + block.size, buf.length); }
    }
    if (start < 0) return;
    let data = buf.subarray(start + vint(buf, start, false).len + 3, end);
    // mkvmerge zlib-compresses PGS blocks. Only the first segments are needed, so a truncated stream is fine.
    try { data = inflateSync(data, { finishFlush: constants.Z_SYNC_FLUSH }); } catch { /* stored uncompressed */ }
    for (let p = 0; p + 14 <= data.length; p += 3 + data.readUInt16BE(p + 1)) {
      // Segment 0x15 is the object definition: id(2) version(1) flags(1) length(3) width(2) height(2).
      if (data[p] === 0x15) { out.push({ t: ev.t, width: data.readUInt16BE(p + 10) }); return; }
    }
  };
  const worker = async () => { for (let ev; (ev = todo.shift()); ) await one(ev).catch(() => {}); };
  await Promise.all(Array.from({ length: MAX_PARALLEL }, worker));
  return out.sort((a, b) => a.t - b.t);
}
