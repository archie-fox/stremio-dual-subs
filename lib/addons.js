// Other Stremio subtitle addons as extra sources. The user links the addons they already use,
// set up with their own languages and keys, and this addon asks them for subtitles too.
import * as store from './cache.js';

const HOUR = 3600;

// Refuses addresses that point back into a private network, since a self-hosted copy would
// otherwise fetch them on behalf of whoever typed the link.
export function safeUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const local = /^(localhost|.*\.local|.*\.internal|.*\.lan)$/i.test(host)
    || /^(0|10|127)\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    || host.includes(':');
  return url.protocol === 'https:' && !local ? url : null;
}

// Addons name languages in their own ways: ISO codes, web codes or plain names.
function languageOf(sub) {
  const text = `${sub.lang_code || ''} ${sub.lang || ''}`.toLowerCase();
  if (/bilingual|\bze\b|\bzhe\b|双语|雙語/.test(text)) return 'zhe';
  if (/zh-tw|zh-hk|zh-hant|\bzht\b|traditional|繁/.test(text)) return 'zht';
  if (/\b(chi|zho|zh|zhs|zh-cn|zh-hans)\b|chinese|中文|简/.test(text)) return 'chi';
  if (/\b(eng|en)\b|english/.test(text)) return 'eng';
  return null;
}

// Returns entries shaped like the ones from lib/opensubs.js, so the rest of the addon treats
// every source alike.
export async function searchAddons(links, type, id, extra) {
  const lists = await Promise.all((links || []).slice(0, 4).map(async (link) => {
    const base = safeUrl(String(link).replace(/\/manifest\.json.*$/, ''));
    if (!base) return [];
    const query = [extra.filename && `filename=${encodeURIComponent(extra.filename)}`, extra.videoSize && `videoSize=${extra.videoSize}`].filter(Boolean).join('&');
    const address = `${base.href.replace(/\/$/, '')}/subtitles/${type}/${encodeURIComponent(id)}${query ? `/${query}` : ''}.json`;
    const key = store.keyOf('addon-subs', address);
    const saved = await store.get(key);
    if (saved) return saved;
    try {
      const res = await fetch(address, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) return [];
      const { subtitles = [] } = await res.json();
      const found = subtitles
        .map((sub) => ({ sub, lang: languageOf(sub), url: safeUrl(sub.url) }))
        .filter((x) => x.lang && x.url)
        .map(({ sub, lang, url }) => {
          const name = String(sub.title || sub.label || sub.id || '');
          return {
            SubLanguageID: lang, SubFormat: 'srt', SubSumCD: '1', SubBad: '0', SubHearingImpaired: '0', SubDownloadsCnt: '0', SubAuthorComment: '',
            MovieReleaseName: name, SubFileName: '', SubDownloadLink: url.href, SubEncoding: '',
            SubHash: store.keyOf(url.href), IDSubtitleFile: store.keyOf(url.href).slice(0, 10), external: base.hostname,
          };
        });
      await store.set(key, found, 6 * HOUR);
      return found;
    } catch {
      return [];
    }
  }));
  return lists.flat();
}
