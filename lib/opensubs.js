// Legacy OpenSubtitles REST API: keyless, and it has Chinese (chi, zht) and bilingual (zhe) tracks.
import { gunzipSync } from 'node:zlib';

const API = 'https://rest.opensubtitles.org/search';
// The shared test user agent. Hosts with real traffic should register their own with OpenSubtitles.
const UA = process.env.OPENSUBTITLES_USER_AGENT || 'TemporaryUserAgent';
const cache = new Map();

async function cached(key, fn) {
  if (!cache.has(key)) {
    if (cache.size > 300) cache.clear();
    cache.set(key, fn().catch((e) => { cache.delete(key); throw e; }));
  }
  return cache.get(key);
}

// The API requires path parameters in alphabetical order.
export function search(params) {
  const path = Object.keys(params).sort().map((k) => `${k}-${encodeURIComponent(params[k])}`).join('/');
  return cached(path, async () => {
    const res = await fetch(`${API}/${path}`, { headers: { 'User-Agent': UA, 'X-User-Agent': UA } });
    if (!res.ok) throw new Error(`search ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  });
}

export function download(url, encoding) {
  if (!/^https:\/\/dl\.opensubtitles\.org\//.test(url)) throw new Error('bad url');
  return cached(url, async () => {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`download ${res.status}`);
    const buf = gunzipSync(Buffer.from(await res.arrayBuffer()));
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      const enc = /950|big5/i.test(encoding || '') ? 'big5' : /utf-?16/i.test(encoding || '') ? 'utf-16le' : 'gb18030';
      return new TextDecoder(enc).decode(buf);
    }
  });
}
