// Legacy OpenSubtitles REST API: keyless, and it has Chinese (chi, zht) and bilingual (zhe) tracks.
import { gunzipSync } from 'node:zlib';
import * as store from './cache.js';
import { safeUrl } from './addons.js';

const API = 'https://rest.opensubtitles.org/search';
// The shared test user agent. Hosts with real traffic should register their own with OpenSubtitles.
const UA = process.env.OPENSUBTITLES_USER_AGENT || 'TemporaryUserAgent';
const cache = new Map();
const DAY = 86400;
const MAX_FILE = 3 << 20;

// Answers are kept in this process and in the shared cache. The source allows only a couple of
// hundred downloads a day from one address, so a file should be fetched once and then reused.
async function cached(key, ttl, fn) {
  if (!cache.has(key)) {
    if (cache.size > 300) cache.clear();
    const stored = store.keyOf('opensubs', key);
    cache.set(key, (async () => {
      const saved = await store.get(stored);
      if (saved !== null) return saved;
      const fresh = await fn();
      await store.set(stored, fresh, ttl);
      return fresh;
    })().catch((e) => { cache.delete(key); throw e; }));
  }
  return cache.get(key);
}

// The API requires path parameters in alphabetical order.
export function search(params) {
  const path = Object.keys(params).sort().map((k) => `${k}-${encodeURIComponent(params[k])}`).join('/');
  return cached(path, DAY, async () => {
    const res = await fetch(`${API}/${path}`, { headers: { 'User-Agent': UA, 'X-User-Agent': UA } });
    if (!res.ok) throw new Error(`search ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  });
}

// Linked subtitle addons are small community servers that refuse bursts, so their files are
// fetched two at a time for each server, and a refusal is tried once more after a pause.
const lanes = new Map();
async function politely(host, task) {
  const lane = lanes.get(host) || { active: 0, waiting: [] };
  lanes.set(host, lane);
  if (lane.active >= 2) await new Promise((go) => lane.waiting.push(go));
  lane.active++;
  try {
    return await task();
  } finally {
    lane.active--;
    lane.waiting.shift()?.();
  }
}

// Fetches a subtitle file as text. Files come gzipped from OpenSubtitles and as plain text
// from linked subtitle addons, in whatever encoding the uploader used.
export function download(url, encoding) {
  const own = /^https:\/\/dl\.opensubtitles\.org\//.test(url);
  if (!own && !safeUrl(url)) throw new Error('bad url');
  return cached(url, 30 * DAY, async () => {
    const get = () => fetch(url, { headers: { 'User-Agent': own ? UA : 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
    const res = own ? await get() : await politely(new URL(url).host, async () => {
      let res = await get();
      for (const pause of [2000, 4000]) {
        if (res.status !== 429) break;
        await new Promise((go) => setTimeout(go, pause));
        res = await get();
      }
      return res;
    });
    // Past its daily allowance the source answers with a web page in place of the file.
    if (!res.ok || /html/.test(res.headers.get('content-type') || '')) throw new Error(`subtitle download refused (${res.status})`);
    let buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_FILE) throw new Error('subtitle file too large');
    if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      const enc = /950|big5/i.test(encoding || '') ? 'big5' : /utf-?16/i.test(encoding || '') || (buf[0] === 0xff && buf[1] === 0xfe) ? 'utf-16le' : 'gb18030';
      return new TextDecoder(enc).decode(buf);
    }
  });
}
