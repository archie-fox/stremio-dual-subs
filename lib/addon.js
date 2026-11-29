// Picks subtitle pairs for a video and builds the merged tracks.
import { search, download } from './opensubs.js';
import { pinyin } from 'pinyin-pro';
import { parseAny, align, merge, toSrt } from './subs.js';

export const manifest = {
  id: 'community.dualsubs.zh-en',
  version: '0.2.0',
  name: 'Dual Subs 中文+English',
  description: 'Chinese and English subtitles on screen together, with optional pinyin, merged into one track and synced to each other.',
  resources: ['subtitles'],
  types: ['movie', 'series'],
  idPrefixes: ['tt'],
  catalogs: [],
};

// Below this share of overlapping cue time, the two files are for different cuts or different films.
const MIN_SCORE = 0.7;

const KINDS = {
  chi: { lang: '双语 简体+English', limit: 3 },
  zht: { lang: '双语 繁體+English', limit: 2 },
  zhe: { lang: '双语 中英 (原版)', limit: 2, mono: true },
};

const tokens = (s) => new Set((s || '').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1));
const similarity = (a, b) => { let n = 0; for (const t of a) if (b.has(t)) n++; return n; };

function rank(subs, fileTokens) {
  return subs
    .filter((s) => ['srt', 'ass', 'ssa'].includes(s.SubFormat) && s.SubSumCD === '1' && s.SubBad !== '1')
    .map((s) => ({ s, sim: similarity(tokens(`${s.MovieReleaseName} ${s.SubFileName}`), fileTokens) }))
    .sort((a, b) => b.sim - a.sim || +b.s.SubDownloadsCnt - +a.s.SubDownloadsCnt)
    .map((x) => x.s);
}

const encode = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const decode = (s) => JSON.parse(Buffer.from(s, 'base64url').toString());

// Returns the merged SRT and how well the two files line up.
const HAN = /[\u4e00-\u9fff]/;
const withPinyin = (cues) =>
  cues.map((c) => ({ ...c, lines: c.lines.flatMap((l) => (HAN.test(l) ? [l, pinyin(l, { nonZh: 'removed' })] : [l])) }));

export async function build({ z, ze, e, ee, m, p }) {
  const [zhRaw, enRaw] = await Promise.all([download(z, ze), download(e, ee)]);
  const en = parseAny(enRaw);
  const zh = parseAny(zhRaw);
  if (!en.length || !zh.length) return { score: 0, srt: '' };
  // English is the timing reference because it is the file most likely to match the video.
  const aligned = align(en, zh);
  const cues = m ? aligned.cues.map((c) => ({ ...c, lines: c.lines.slice(0, 2) })) : merge(aligned.cues, en);
  return { score: aligned.score, srt: toSrt(p ? withPinyin(cues) : cues) };
}

export async function list(type, id, extra, baseUrl) {
  const [imdb, season, episode] = id.split(':');
  const base = { imdbid: imdb.replace(/^tt/, '') };
  if (type === 'series' && season && episode) Object.assign(base, { season, episode });
  const fileTokens = tokens(extra.filename);

  const byLang = (sublanguageid) => search({ ...base, sublanguageid }).catch(() => []);
  const byHash = extra.videoHash && extra.videoSize
    ? search({ moviebytesize: extra.videoSize, moviehash: extra.videoHash, sublanguageid: 'eng' }).catch(() => [])
    : [];
  const [hashEn, en, ...zhLists] = await Promise.all([byHash, byLang('eng'), ...Object.keys(KINDS).map(byLang)]);

  // A hash match is an English file made for this exact video, so it wins over name similarity.
  const ref = [...rank(hashEn, fileTokens), ...rank(en, fileTokens).filter((s) => s.SubHearingImpaired !== '1'), ...rank(en, fileTokens)][0];
  if (!ref) return [];

  const candidates = Object.entries(KINDS).flatMap(([code, kind], i) =>
    rank(zhLists[i], fileTokens).slice(0, kind.limit).map((s) => ({
      lang: kind.lang,
      payload: { z: s.SubDownloadLink, ze: s.SubEncoding, e: ref.SubDownloadLink, ee: ref.SubEncoding, ...(kind.mono ? { m: 1 } : {}) },
      id: `dual-${s.IDSubtitleFile}-${ref.IDSubtitleFile}`,
    })),
  );

  const built = await Promise.all(candidates.map((c) => build(c.payload).then((r) => ({ ...c, score: r.score })).catch(() => null)));
  const good = built.filter((c) => c && c.score >= MIN_SCORE).sort((a, b) => b.score - a.score);
  // Each merged track also gets a three-line variant with pinyin under the Chinese.
  const triple = good
    .filter((c) => !c.payload.m)
    .map((c) => ({ ...c, id: `${c.id}-py`, lang: c.lang.replace('双语', '三行').replace('+', '+拼音+'), payload: { ...c.payload, p: 1 } }));
  return [...good, ...triple].map((c) => ({ id: c.id, lang: c.lang, url: `${baseUrl}/dual/${encode(c.payload)}.srt` }));
}
