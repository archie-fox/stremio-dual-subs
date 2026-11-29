// Picks subtitle pairs for a video and builds the merged tracks.
import { toPinyin } from './pinyin.js';
import { search, download } from './opensubs.js';
import { findStream, topStream } from './source.js';
import * as cache from './cache.js';
import { inspect, lineWidths } from './mkv.js';
import { parseAny, align, shift, syncToEvents, widthMatch, merge, toSrt } from './subs.js';

export const manifest = {
  id: 'community.dualsubs.zh-en',
  version: '0.7.1',
  // Stremio prints this name under every track, so it must not read like a track's contents.
  name: 'Dual Subs',
  description:
    'Adds three subtitle tracks: Chinese + English, Chinese + pinyin + English, and Chinese. With a stream addon linked, they are synced to the video file itself and matched to its Chinese dub.',
  resources: ['subtitles'],
  types: ['movie', 'series'],
  idPrefixes: ['tt'],
  catalogs: [],
  behaviorHints: { configurable: true },
};

// Below this share of overlapping cue time, the two files are for different cuts or different films.
const MIN_SCORE = 0.7;
// A subtitle file is taken as the text of a built-in dub track when its line lengths correlate
// this strongly with the track's line widths. Other translations of the same film score 0.5 to 0.8.
// Fewer samples than this make the correlation too noisy to trust.
const DUB_MATCH = { r: 0.88, samples: 15 };
// Below this share of lines landing on the file's own subtitle times, the sync is not trusted.
const MIN_SYNC_HIT = 0.5;

// Track names in Stremio's subtitle menu, which cuts names off at about 18 characters.
const LABELS = { both: 'Chinese + English', pinyin: 'Chinese+Pinyin+EN', chinese: 'Chinese' };
// Most variants of each track, one per Chinese version of the film.
const MAX_VARIANTS = 3;
const PINYIN_VERSION = 2;

const SCRIPTS = {
  chi: { name: 'Simplified', limit: 4 },
  zht: { name: 'Traditional', limit: 3 },
  zhe: { name: 'Bilingual file', limit: 1, mono: true },
};

const tokens = (s) => new Set((s || '').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1));
const similarity = (a, b) => { let n = 0; for (const t of a) if (b.has(t)) n++; return n; };
const nameOf = (s) => `${s.MovieReleaseName} ${s.SubFileName}`;

const SOURCES = {
  bd: ['bluray', 'blu', 'bdrip', 'brrip', 'bdremux', 'remux', 'uhd'],
  web: ['web', 'webrip', 'webdl', 'amzn', 'nf', 'dsnp', 'hmax'],
  dvd: ['dvdrip', 'dvd', 'dvdscr', 'dvdr'],
  tv: ['hdtv', 'pdtv'],
  cam: ['cam', 'hdcam', 'ts', 'tc', 'hc'],
};
const sourceOf = (t) => Object.keys(SOURCES).find((k) => SOURCES[k].some((w) => t.has(w)));
// Release group is the text after the last hyphen: "...x264-CMCT.chs.srt" -> "cmct".
const groupOf = (name) => ((name || '').match(/-([A-Za-z0-9]{2,12})(?:[ .][^-]*)?$/) || [])[1]?.toLowerCase();

const usable = (s) => ['srt', 'ass', 'ssa'].includes(s.SubFormat) && s.SubSumCD === '1' && s.SubBad !== '1';

// How likely a subtitle file was made for this video file, from names alone.
function fit(s, video) {
  const t = tokens(nameOf(s));
  const sameGroup = video.group && groupOf(s.MovieReleaseName) === video.group;
  const sameSource = video.source && sourceOf(t) === video.source;
  return similarity(t, video.tokens) + (sameGroup ? 5 : 0) + (sameSource ? 2 : 0);
}

const rank = (subs, video) =>
  subs
    .filter(usable)
    .map((s) => ({ s, fit: fit(s, video) }))
    .sort((a, b) => b.fit - a.fit || +b.s.SubDownloadsCnt - +a.s.SubDownloadsCnt)
    .map((x) => x.s);

// Dub names as they appear in subtitle file names and in video track names.
const DUBS = [
  [/上译|上譯/, 'Shanghai dub'],
  [/台配|臺配/, 'Taiwan dub'],
  [/粤|粵|cantonese/i, 'Cantonese dub'],
  [/国配|國配|公映|配音|国语|國語|普通话|mandarin/i, 'Mandarin dub'],
];
const dubName = (text) => (DUBS.find(([re]) => re.test(text)) || [])[1];

const HAN = /[一-鿿]/;
const withPinyin = (cues) =>
  cues.map((c) => ({ ...c, lines: c.lines.flatMap((l) => (HAN.test(l) ? [l, toPinyin(l)] : [l])) }));

const encode = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const decode = (s) => JSON.parse(Buffer.from(s, 'base64url').toString());

const cuesOf = async (s) => parseAny(await download(s.SubDownloadLink, s.SubEncoding));

// Builds the merged SRT. `zt` and `et` are the [scale, offset] timing fixes worked out when the
// track was listed. Without them the Chinese file is aligned to the English one here.
export async function build({ z, ze, zt, e, ee, et, m, p, c }) {
  const [zhRaw, enRaw] = await Promise.all([download(z, ze), download(e, ee)]);
  let en = parseAny(enRaw);
  let zh = parseAny(zhRaw);
  if (!en.length || !zh.length) return { score: 0, srt: '' };
  if (et) en = shift(en, ...et);
  let score = 1;
  if (zt) zh = shift(zh, ...zt);
  else ({ cues: zh, score } = align(en, zh));
  // `c` is Chinese only, `m` a file that is already bilingual, otherwise Chinese over English.
  const cues = c ? zh : m ? zh.map((x) => ({ ...x, lines: x.lines.slice(0, 2) })) : merge(zh, en);
  return { score, srt: toSrt(p ? withPinyin(cues) : cues) };
}

// Picks the English file whose timing most likely matches the video. Files named for the same
// release win. Otherwise the top pick must agree with another file, since most rips of one cut
// share timing and an outlier is probably a different cut.
async function loadReferences(en, hashEn, video) {
  const ranked = [...rank(hashEn, video), ...rank(en, video).filter((s) => s.SubHearingImpaired !== '1'), ...rank(en, video)];
  const top = [...new Map(ranked.map((s) => [s.IDSubtitleFile, s])).values()].slice(0, 3);
  const refs = (await Promise.all(top.map((s) => cuesOf(s).then((cues) => ({ s, cues })).catch(() => null)))).filter((r) => r?.cues.length);
  if (refs.length < 3 || hashEn.length || (video.group && groupOf(refs[0].s.MovieReleaseName) === video.group)) return refs;
  const agree = (a, b) => { const r = align(a.cues, b.cues); return r.score >= 0.8 && r.scale === 1 && Math.abs(r.offset) < 700; };
  if (agree(refs[0], refs[1]) || agree(refs[0], refs[2])) return refs;
  return agree(refs[1], refs[2]) ? [refs[1], refs[2], refs[0]] : refs;
}

// Reads the video file itself: its built-in subtitle tracks give exact timing, and their names
// say which dub each belongs to. Returns null when there is no linked stream addon, the file
// is not Matroska, or it has no built-in subtitles.
async function readVideo(config, type, id, extra) {
  try {
    const url = await findStream(config.src, type, id, extra);
    if (!url) return null;
    const file = await inspect(url, +extra.videoSize || 0);
    const subs = file.tracks.filter((t) => t.type === 0x11 && file.events[t.number]?.length > 50);
    if (!subs.length) return null;
    const isChinese = (t) => /^(chi|zho|zh)/i.test(t.lang) || HAN.test(t.name.replace(/英/g, ''));
    const english = subs.find((t) => !isChinese(t) && (/^en/i.test(t.lang) || /英|eng/i.test(t.name))) || subs.find((t) => !isChinese(t));
    return {
      file,
      // Timing comes from the English track when there is one, since English files are matched to it.
      timing: file.events[(english || subs[0]).number].map((e) => e.t),
      dubs: subs.filter((t) => isChinese(t) && t.codec === 'S_HDMV/PGS' && dubName(t.name)).slice(0, 3),
    };
  } catch {
    return null;
  }
}

async function compute(type, id, extra, config) {
  const [imdb, season, episode] = id.split(':');
  const base = { imdbid: imdb.replace(/^tt/, '') };
  if (type === 'series' && season && episode) Object.assign(base, { season, episode });
  const fileTokens = tokens(extra.filename);
  const video = { tokens: fileTokens, source: sourceOf(fileTokens), group: groupOf((extra.filename || '').replace(/\s*\.\w{2,4}$/, '')) };

  const byLang = (sublanguageid) => search({ ...base, sublanguageid }).catch(() => []);
  const byHash = extra.videoHash && extra.videoSize
    ? search({ moviebytesize: extra.videoSize, moviehash: extra.videoHash, sublanguageid: 'eng' }).catch(() => [])
    : [];
  const [media, hashEn, en, ...zhLists] = await Promise.all([readVideo(config, type, id, extra), byHash, byLang('eng'), ...Object.keys(SCRIPTS).map(byLang)]);

  const refs = await loadReferences(en, hashEn, video);
  if (!refs.length) return { tracks: [], synced: false };

  // With the video file readable, the English file is synced to it and the best-fitting one wins.
  let ref = refs[0], et = null;
  if (media) {
    const synced = refs.map((r) => ({ r, sync: syncToEvents(media.timing, r.cues) })).sort((a, b) => b.sync.hit - a.sync.hit)[0];
    if (synced.sync.hit >= MIN_SYNC_HIT) {
      ref = synced.r;
      et = [synced.sync.scale, synced.sync.offset];
    }
  }
  const enCues = et ? shift(ref.cues, ...et) : ref.cues;

  const candidates = Object.entries(SCRIPTS).flatMap(([, script], i) => {
    const ranked = rank(zhLists[i], video);
    // Files that name a dub are always worth checking, however few downloads they have.
    const unique = [...new Map([...ranked.filter((s) => dubName(nameOf(s))), ...ranked].map((s) => [s.SubHash, s])).values()];
    return unique.slice(0, script.limit).map((s) => ({ s, script }));
  });

  const analysed = (await Promise.all(candidates.map(async ({ s, script }) => {
    try {
      const zh = await cuesOf(s);
      const aligned = align(enCues, zh);
      if (aligned.score < MIN_SCORE) return null;
      const sig = `${zh.length}:${zh[0].lines.join('')}:${zh.at(-1).lines.join('')}`;
      return { s, script, cues: aligned.cues, zt: [aligned.scale, aligned.offset], score: aligned.score, fit: fit(s, video), sig };
    } catch {
      return null;
    }
  }))).filter(Boolean);

  // Match each built-in dub track to the subtitle file that carries its wording.
  const texts = analysed.filter((c) => !c.script.mono);
  if (et && media.dubs.length && texts.length) {
    // Lines of every version start at about the same moments, so any file locates them.
    const starts = texts[0].cues.map((c) => c.start);
    const widths = await Promise.all(media.dubs.map((t) => lineWidths(media.file, t.number, starts).catch(() => [])));
    // A file gets the dub whose track it fits best. The same wording can exist in both scripts,
    // so one dub may label more than one file.
    for (const c of texts) {
      const fits = widths.map((w, k) => ({ k, ...widthMatch(w, c.cues) })).filter((x) => x.n >= DUB_MATCH.samples && x.r >= DUB_MATCH.r);
      const best = fits.sort((a, b) => b.r - a.r)[0];
      if (best) { c.track = media.dubs[best.k].name; c.order = best.k; }
    }
  }

  for (const c of analysed) {
    // Without a built-in track to compare against, a dub is only claimed when the file names one.
    c.dub = !c.script.mono && Boolean(dubName(c.track || nameOf(c.s) + c.s.SubAuthorComment));
    c.matched = Boolean(c.track);
    c.order ??= 99;
  }

  // Best first: files matched to a dub in the video, in the order of its tracks (the first is
  // usually the default audio), then files that name a dub, then Simplified before Traditional.
  // A file that is already bilingual is the last resort.
  const scriptOrder = Object.values(SCRIPTS);
  const good = analysed.sort((a, b) =>
    (a.script.mono || 0) - (b.script.mono || 0) || b.matched - a.matched || a.order - b.order || b.dub - a.dub ||
    scriptOrder.indexOf(a.script) - scriptOrder.indexOf(b.script) || b.fit - a.fit || b.score - a.score);
  // The same subtitle is often uploaded more than once.
  const distinct = [...new Map(good.map((c) => [c.sig, c]).reverse()).values()].reverse();
  const texts2 = distinct.filter((c) => !c.script.mono);
  const kept = (texts2.length ? texts2 : distinct).slice(0, MAX_VARIANTS);

  // Stremio groups tracks by name, so the menu shows three entries. When the video has several
  // Chinese versions, each entry holds one variant per version, best match first.
  const tracks = (label, flags, usable) =>
    kept.filter(usable).map((c) => {
      const payload = { z: c.s.SubDownloadLink, ze: c.s.SubEncoding, zt: c.zt, e: ref.s.SubDownloadLink, ee: ref.s.SubEncoding, ...(et ? { et } : {}), ...(c.script.mono ? { m: 1 } : {}), ...flags };
      return { id: `dual-${c.s.IDSubtitleFile}-${ref.s.IDSubtitleFile}-${Object.keys(flags).join('')}`, lang: label, path: `/dual/${encode(payload)}.srt` };
    });
  return {
    tracks: [
      ...tracks(LABELS.both, {}, () => true),
      // The number is the pinyin version: raising it gives the tracks new addresses, past old cached files.
      ...tracks(LABELS.pinyin, { p: PINYIN_VERSION }, (c) => !c.script.mono),
      ...tracks(LABELS.chinese, { c: 1 }, (c) => !c.script.mono),
    ],
    synced: Boolean(et),
  };
}

const DAY = 86400;
const running = new Map();

// The track list for a video. Working it out takes seconds (finding and reading the file is
// slow), so the answer is cached, and a second request for the same video waits for the first
// instead of starting again. Returns { subtitles, ttl } with ttl in seconds.
export async function list(type, id, extra, baseUrl, config = {}) {
  const linked = Boolean(config.src);
  const key = cache.keyOf('list', manifest.version, linked, type, id, extra.filename || '', extra.videoSize || '');
  const withUrls = (r) => ({ subtitles: r.tracks.map(({ path, ...t }) => ({ ...t, url: baseUrl + path })), ttl: r.ttl });

  let result = await cache.get(key);
  if (!result && !running.has(key) && (await cache.get(`${key}:busy`))) {
    // Another instance is already on it: wait for its answer.
    for (let i = 0; i < 60 && !result; i++) {
      await new Promise((go) => setTimeout(go, 700));
      result = await cache.get(key);
    }
  }
  if (result) return withUrls(result);

  if (!running.has(key)) {
    running.set(key, (async () => {
      try {
        await cache.set(`${key}:busy`, 1, 50);
        const { tracks, synced } = await compute(type, id, extra, config);
        // A result that should improve on a retry (nothing found, or the file could not be read) is kept briefly.
        const ttl = tracks.length && (synced || !linked) ? 30 * DAY : 300;
        const value = { tracks, ttl: Math.min(ttl, 6 * 3600) };
        await cache.set(key, value, ttl);
        return value;
      } finally {
        running.delete(key);
      }
    })());
  }
  return withUrls(await running.get(key));
}

// The merged file for a track address, cached so that a prepared track opens at once.
export async function file(encoded) {
  const key = cache.keyOf('srt', encoded);
  const hit = await cache.get(key);
  if (hit) return hit;
  const { srt } = await build(decode(encoded));
  if (srt) await cache.set(key, srt, 7 * DAY);
  return srt;
}

// Called when the user opens a title, before anything plays: works out the tracks for the stream
// they are most likely to pick and builds the first variant of each, so that the subtitle menu
// and the subtitles are ready by the time the video starts.
export async function prepare(type, id, baseUrl, config) {
  const top = await topStream(config.src, type, id);
  if (!top) return;
  const { subtitles } = await list(type, id, top, baseUrl, config);
  const first = [...new Map(subtitles.map((t) => [t.lang, t]).reverse()).values()];
  await Promise.all(first.map((t) => file(t.url.match(/dual\/([\w-]+)\.srt/)[1]).catch(() => {})));
}
