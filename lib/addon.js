// Picks subtitle pairs for a video and builds the merged tracks.
import { toPinyin, toSimplified, isTraditional } from './pinyin.js';
import { searchAddons } from './addons.js';
import { search, download } from './opensubs.js';
import { findStream, topStreams } from './source.js';
import * as cache from './cache.js';
import { inspect, lineWidths, showEvents } from './mkv.js';
import { parseAny, align, shift, syncToEvents, nudgeToEvents, widthMatch, merge, toSrt } from './subs.js';

export const manifest = {
  id: 'community.dualsubs.zh-en',
  version: '0.9.0',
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
const DUB_MATCH = { r: 0.88, samples: 14 };
// A Chinese file is put on a built-in Chinese track's timing when this share of its lines
// start where that track's lines start. Below it, the file follows the English file instead.
const MIN_DIRECT_HIT = 0.4;
// Below this share of lines landing on the file's own subtitle times, the sync is not trusted.
const MIN_SYNC_HIT = 0.5;

// Track names in Stremio's subtitle menu, which cuts names off at about 18 characters.
const LABELS = { both: 'Chinese + English', pinyin: 'Chinese+Pinyin+EN', chinese: 'Chinese' };
// Most variants of each track, one per Chinese version of the film.
const MAX_VARIANTS = 3;
const PINYIN_VERSION = 3;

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
// Adds the pinyin line and, when asked, shows Traditional text in Simplified characters.
// Pinyin is worked out from the original line, which says more about the reading.
const present = (cues, pinyin, simplified) =>
  cues.map((c) => ({
    ...c,
    lines: c.lines.flatMap((l) => (HAN.test(l) ? [simplified ? toSimplified(l) : l, ...(pinyin ? [toPinyin(l)] : [])] : [l])),
  }));

const encode = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const decode = (s) => JSON.parse(Buffer.from(s, 'base64url').toString());

// The same subtitle is sometimes offered by a linked subtitle addon too (`alt`). That copy is
// used when the first source refuses the download, as it does past its daily allowance.
const cuesOf = async (s) => {
  try {
    return parseAny(await download(s.SubDownloadLink, s.SubEncoding));
  } catch (err) {
    if (!s.alt) throw err;
    const cues = parseAny(await download(s.alt.SubDownloadLink, ''));
    Object.assign(s, { SubDownloadLink: s.alt.SubDownloadLink, SubEncoding: '' });
    return cues;
  }
};

// Builds the merged SRT. `zt` and `et` are the [scale, offset] timing fixes worked out when the
// track was listed. Without them the Chinese file is aligned to the English one here.
export async function build({ z, ze, zt, e, ee, et, m, p, c, s }) {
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
  return { score, srt: toSrt(p || s ? present(cues, p, s) : cues) };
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

// Prints how long each stage takes when DEBUG_TIMING is set.
const timer = (name, record) => {
  let t = Date.now();
  return (stage) => {
    if (process.env.DEBUG_TIMING) console.log(`${name}: ${stage} ${Date.now() - t} ms`);
    if (record) record[stage] = Date.now() - t;
    t = Date.now();
  };
};

// Reads the video file itself: its built-in subtitle tracks give exact timing, and their names
// say which dub each belongs to. Returns { failed: reason } when the file cannot be used: it is
// not in the linked addon's list, is not Matroska, or has no built-in subtitles.
async function readVideo(config, type, id, extra, wantWidths) {
  try {
    const ms = {};
    const lap = timer('video', ms);
    const url = await findStream(config.src, type, id, extra);
    lap('find stream');
    if (!url) return { failed: 'stream not found in the linked addon' };
    const file = await inspect(url, +extra.videoSize || 0);
    const subs = file.tracks.filter((t) => t.type === 0x11 && file.events[t.number]?.length > 50);
    if (!subs.length) return { failed: `no built-in subtitle tracks (${file.tracks.filter((t) => t.type === 0x11).length} listed, none indexed)` };
    // Track names are often Chinese even for the English track (原盘英文), so the name is checked
    // for what it says before the language code is trusted.
    const saysEnglish = (t) => /英文|英语|英語|english/i.test(t.name) && !/中英|英中|双语|雙語/.test(t.name);
    const isChinese = (t) => !saysEnglish(t) && (/^(chi|zho|zh)/i.test(t.lang) || HAN.test(t.name));
    const english = subs.find(saysEnglish) || subs.find((t) => !isChinese(t) && /^en/i.test(t.lang)) || subs.find((t) => !isChinese(t));
    lap('read index');
    // Built-in Chinese picture tracks: one per dub, or simply the release's own Chinese subtitle.
    // Two tracks whose lines appear at the same moments are one subtitle in two scripts. Their
    // lines are equally long, so sampling one of them is enough.
    const sameTiming = (a, b) => {
      const x = showEvents(file.events[a.number], a), y = showEvents(file.events[b.number], b);
      if (Math.abs(x.length - y.length) > x.length * 0.05) return false;
      let same = 0;
      for (let i = 0; i < Math.min(x.length, y.length); i += 10) if (Math.abs(x[i].t - y[i].t) <= 60) same++;
      return same >= Math.min(x.length, y.length) / 10 * 0.8;
    };
    const dubs = subs
      .filter((t) => isChinese(t) && t.codec === 'S_HDMV/PGS')
      .filter((t, i, all) => !all.slice(0, i).some((earlier) => sameTiming(earlier, t)))
      .slice(0, 3);
    // Sampled here, straight after the index, so it overlaps with the subtitle downloads.
    // With fewer than two Chinese files there is nothing to choose between, so no need to look.
    const widths = (await wantWidths) ? await Promise.all(dubs.map((t) => lineWidths(file, t.number, dubs.length > 2 ? 16 : 20).catch(() => []))) : dubs.map(() => []);
    lap('sample lines');
    return {
      file,
      // Timing comes from the English track when there is one, since English files are matched to it.
      timing: showEvents(file.events[(english || subs[0]).number], english || subs[0]).map((e) => e.t),
      // Every built-in Chinese track, text or picture, for timing Chinese files directly.
      chinese: subs.filter(isChinese).slice(0, 4).map((t) => showEvents(file.events[t.number], t).map((e) => e.t)),
      dubs,
      widths,
      ms,
      english: Boolean(english),
    };
  } catch (err) {
    return { failed: String(err.message || err) };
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
  const ms = {};
  const lap = timer('subs', ms);
  // The video is slow to find and read, so everything else is fetched while that runs.
  let decide;
  const wantWidths = new Promise((go) => { decide = go; });
  const mediaReady = config.src ? readVideo(config, type, id, extra, wantWidths) : Promise.resolve({ failed: 'no stream addon linked' });
  const [hashEn, ownEn, more, ...ownLists] = await Promise.all([byHash, byLang('eng'), searchAddons(config.subs, type, id, extra), ...Object.keys(SCRIPTS).map(byLang)]);
  // Subtitles from linked subtitle addons join the lists. One that is already listed under the
  // same release name is kept as a second way to download it.
  const withMore = (own, lang) => {
    const list = own.map((s) => ({ ...s }));
    const byName = new Map(list.map((s) => [s.MovieReleaseName.trim().toLowerCase(), s]));
    for (const x of more.filter((m) => m.SubLanguageID === lang)) {
      const twin = byName.get(x.MovieReleaseName.trim().toLowerCase());
      if (twin) twin.alt = x; else list.push({ ...x });
    }
    return list;
  };
  const en = withMore(ownEn, 'eng');
  const zhLists = Object.keys(SCRIPTS).map((lang, i) => withMore(ownLists[i], lang));
  lap('search');

  const candidates = Object.entries(SCRIPTS).flatMap(([, script], i) => {
    const ranked = rank(zhLists[i], video);
    // Files that name a dub are always worth checking, however few downloads they have.
    const unique = [...new Map([...ranked.filter((s) => dubName(nameOf(s))), ...ranked].map((s) => [s.SubHash, s])).values()];
    return unique.slice(0, script.limit).map((s) => ({ s, script }));
  });
  decide(candidates.filter((c) => !c.script.mono).length > 1);
  let refused = '';
  const [refs, raws, read] = await Promise.all([
    loadReferences(en, hashEn, video),
    Promise.all(candidates.map(({ s }) => cuesOf(s).catch((err) => { refused = String(err.message || err); return []; }))),
    mediaReady,
  ]);
  // What happened, for test/batch.js and for debugging a title that will not sync.
  const info = { video: read.failed || 'read', english: en.length, chinese: candidates.length, fromAddons: more.length };
  if (refused || (en.length && !refs.length)) info.downloads = refused || 'English subtitle downloads failed';
  const media = read.failed ? null : read;
  lap('download and video');
  if (!refs.length) return { tracks: [], synced: false, info };

  // With the video file readable, the English file is synced to it and the best-fitting one wins.
  let ref = refs[0], et = null;
  if (media) {
    const synced = refs.map((r) => ({ r, sync: syncToEvents(media.timing, r.cues) })).sort((a, b) => b.sync.hit - a.sync.hit)[0];
    Object.assign(info, { syncHit: +synced.sync.hit.toFixed(2), syncOffset: synced.sync.offset, syncScale: +synced.sync.scale.toFixed(4), syncVia: media.english ? 'English track' : 'first track', pictureTracks: media.dubs.map((t) => t.name || t.lang) });
    if (media.english && synced.sync.hit >= MIN_SYNC_HIT) {
      ref = synced.r;
      et = [synced.sync.scale, synced.sync.offset];
    } else if (media.chinese.length) {
      // No usable English track, as on many Chinese releases. Then a Chinese file is synced to a
      // built-in Chinese track instead, and the English file is lined up with that Chinese file.
      const anchor = candidates
        .map(({ script }, i) => ({ script, cues: raws[i] }))
        .filter((c) => !c.script.mono && c.cues.length)
        .slice(0, 3)
        .flatMap((c) => media.chinese.slice(0, 2).map((events) => ({ c, sync: syncToEvents(events, c.cues) })))
        .sort((x, y) => y.sync.hit - x.sync.hit)[0];
      if (anchor && anchor.sync.hit >= MIN_SYNC_HIT && anchor.sync.hit > synced.sync.hit) {
        const placed = shift(anchor.c.cues, anchor.sync.scale, anchor.sync.offset);
        const fitted = refs.map((r) => ({ r, fit: align(placed, r.cues) })).sort((x, y) => y.fit.score - x.fit.score)[0];
        if (fitted.fit.score >= MIN_SCORE) {
          ref = fitted.r;
          et = [fitted.fit.scale, fitted.fit.offset];
          Object.assign(info, { syncHit: +anchor.sync.hit.toFixed(2), syncOffset: fitted.fit.offset, syncScale: +fitted.fit.scale.toFixed(4), syncVia: 'Chinese track' });
        }
      }
      if (!et && synced.sync.hit >= MIN_SYNC_HIT) {
        ref = synced.r;
        et = [synced.sync.scale, synced.sync.offset];
      }
    } else if (synced.sync.hit >= MIN_SYNC_HIT) {
      ref = synced.r;
      et = [synced.sync.scale, synced.sync.offset];
    }
    info.synced = Boolean(et);
  }
  const enCues = et ? shift(ref.cues, ...et) : ref.cues;

  const analysed = candidates.map(({ s, script }, i) => {
    const zh = raws[i];
    if (!zh.length) return null;
    const aligned = align(enCues, zh);
    if (aligned.score < MIN_SCORE) return null;
    const sig = `${zh.length}:${zh[0].lines.join('')}:${zh.at(-1).lines.join('')}`;
    // The script is read from the text itself, since sources often label it loosely.
    if (!script.mono) script = isTraditional(zh.slice(0, 200).map((c) => c.lines.join('')).join('')) ? SCRIPTS.zht : SCRIPTS.chi;
    return { s, script, raw: zh, cues: aligned.cues, zt: [aligned.scale, aligned.offset], score: aligned.score, fit: fit(s, video), sig };
  }).filter(Boolean);
  lap('align');

  // Match each built-in picture track to the subtitle file that carries its wording.
  const texts = analysed.filter((c) => !c.script.mono);
  if (et && media.dubs.length && texts.length) {
    const shows = media.dubs.map((t) => showEvents(media.file.events[t.number], t).map((e) => e.t));
    for (const c of texts) {
      const fits = media.widths.map((w, k) => {
        // Put the file on this track's own timing first. A file that belongs to the track then
        // lines up line for line, which makes its match clear and gives it that track's timing.
        const nudge = nudgeToEvents(shows[k], c.cues);
        const moved = nudge.hit >= MIN_DIRECT_HIT ? nudge.shift : 0;
        const fit = widthMatch(w, moved ? shift(c.cues, 1, moved) : c.cues);
        if (process.env.DEBUG_TIMING) console.log('width fit', nameOf(c.s).slice(0, 44), media.dubs[k].name, `r ${fit.r.toFixed(2)} n ${fit.n} nudge ${nudge.shift} hit ${nudge.hit.toFixed(2)}`);
        return { k, moved, ...fit };
      }).filter((x) => x.n >= DUB_MATCH.samples && x.r >= DUB_MATCH.r);
      // A file gets the track it fits best.
      const best = fits.sort((a, b) => b.r - a.r)[0];
      if (!best) continue;
      c.track = media.dubs[best.k].name;
      c.order = best.k;
      c.zt = [c.zt[0], c.zt[1] + best.moved];
    }
  }

  for (const c of analysed) {
    // Without a built-in track to compare against, a dub is only claimed when the file names one.
    c.dub = !c.script.mono && Boolean(dubName(c.track || nameOf(c.s) + c.s.SubAuthorComment));
    c.matched = Boolean(c.track);
    c.order ??= 99;
    // Shown beside each variant in Stremio's menu, so the versions can be told apart.
    c.label = c.script.mono ? c.script.name : dubName(c.track || '') || (c.track ? 'Matches this video' : dubName(nameOf(c.s) + c.s.SubAuthorComment) || c.script.name);
  }

  // Best first: files matched to a dub in the video, in the order of its tracks (the first is
  // usually the default audio), then files that name a dub, then Simplified before Traditional.
  // A file that is already bilingual is the last resort.
  const scriptOrder = Object.values(SCRIPTS);
  // A reader of Traditional gets Traditional files first. A reader of Simplified needs no such
  // step, because every file is shown in Simplified for them.
  const wanted = (c) => (config.zh === 't' && c.script === SCRIPTS.zht ? 1 : 0);
  const good = analysed.sort((a, b) =>
    (a.script.mono || 0) - (b.script.mono || 0) || wanted(b) - wanted(a) || b.matched - a.matched || a.order - b.order || b.dub - a.dub ||
    scriptOrder.indexOf(a.script) - scriptOrder.indexOf(b.script) || b.fit - a.fit || b.score - a.score);
  // The same subtitle is often uploaded more than once.
  const distinct = [...new Map(good.map((c) => [c.sig, c]).reverse()).values()].reverse();
  const texts2 = distinct.filter((c) => !c.script.mono);
  const kept = (texts2.length ? texts2 : distinct).slice(0, MAX_VARIANTS);

  // Stremio groups tracks by name, so the menu shows three entries. When the video has several
  // Chinese versions, each entry holds one variant per version, best match first.
  // Two variants with the same description get a number.
  kept.forEach((c, i) => {
    const same = kept.filter((x) => x.label === c.label);
    c.variant = same.length > 1 ? `${c.label} ${same.indexOf(c) + 1}` : c.label;
  });
  const tracks = (label, flags, usable) =>
    kept.filter(usable).map((c) => {
      const payload = { z: c.s.SubDownloadLink, ze: c.s.SubEncoding, zt: c.zt, e: ref.s.SubDownloadLink, ee: ref.s.SubEncoding, ...(et ? { et } : {}), ...(c.script.mono ? { m: 1 } : {}), ...(config.zh === 's' ? { s: 1 } : {}), ...flags };
      return { id: `dual-${c.s.IDSubtitleFile}-${ref.s.IDSubtitleFile}-${Object.keys(flags).join('')}`, lang: label, label: c.variant, path: `/dual/${encode(payload)}.srt` };
    });
  lap('match and order');
  return {
    tracks: [
      ...tracks(LABELS.both, {}, () => true),
      // The number is the pinyin version: raising it gives the tracks new addresses, past old cached files.
      ...tracks(LABELS.pinyin, { p: PINYIN_VERSION }, (c) => !c.script.mono),
      ...tracks(LABELS.chinese, { c: 1 }, (c) => !c.script.mono),
    ],
    synced: Boolean(et),
    info: { ...info, variants: kept.map((c) => c.variant), ms: { ...media?.ms, ...ms } },
  };
}

const DAY = 86400;
const running = new Map();

// The track list for a video. Working it out takes seconds (finding and reading the file is
// slow), so the answer is cached, and a second request for the same video waits for the first
// instead of starting again. Returns { subtitles, ttl } with ttl in seconds.
export async function list(type, id, extra, baseUrl, config = {}) {
  const linked = Boolean(config.src);
  const key = cache.keyOf('list', manifest.version, linked, config.zh || '', config.subs || [], type, id, extra.filename || '', extra.videoSize || '');
  const withUrls = (r) => ({ subtitles: r.tracks.map(({ path, ...t }) => ({ ...t, url: baseUrl + path })), ttl: r.ttl, info: r.info });

  let result = await cache.get(key);
  if (!result && !running.has(key) && (await cache.get(`${key}:busy`))) {
    // Another instance is already on it: wait for its answer.
    for (let i = 0; i < 160 && !result; i++) {
      await new Promise((go) => setTimeout(go, 250));
      result = await cache.get(key);
    }
  }
  if (result) return withUrls(result);

  if (!running.has(key)) {
    running.set(key, (async () => {
      try {
        await cache.set(`${key}:busy`, 1, 50);
        const { tracks, synced, info } = await compute(type, id, extra, config);
        // A result that should improve on a retry (nothing found, or the file could not be read) is kept briefly.
        // So is one made while the subtitle source was refusing downloads.
        const ttl = tracks.length && (synced || !linked) && !info.downloads ? 30 * DAY : 300;
        const value = { tracks, ttl: Math.min(ttl, 6 * 3600), info };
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

// Called when the user opens a title, before anything plays: works out the tracks for the streams
// they are most likely to pick and builds the first variant of each, so that the subtitle menu
// and the subtitles are ready by the time the video starts. The first stream is finished before
// the next is begun, since the file host allows only a few reads at a time.
const PREPARED_STREAMS = 3;
export async function prepare(type, id, baseUrl, config) {
  for (const stream of await topStreams(config.src, type, id, PREPARED_STREAMS)) {
    const { subtitles } = await list(type, id, stream, baseUrl, config).catch(() => ({ subtitles: [] }));
    const first = [...new Map(subtitles.map((t) => [t.lang, t]).reverse()).values()];
    await Promise.all(first.map((t) => file(t.url.match(/dual\/([\w-]+)\.srt/)[1]).catch(() => {})));
  }
}
