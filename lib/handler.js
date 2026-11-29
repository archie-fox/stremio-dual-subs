// The addon's HTTP handler: a plain Node (req, res) function, so it runs under any Node host.
import { manifest, list, file, prepare, decode } from './addon.js';
import { later } from './cache.js';
import { readFileSync } from 'node:fs';
import { page } from './page.js';

const logo = readFileSync(new URL('../assets/logo.png', import.meta.url));

// `shared` seconds are for the CDN. Clients only keep a response when `client` is set, so that
// a new deploy plus a CDN purge reaches every device at once.
const send = (res, status, body, type, shared, client = 0) => {
  res.statusCode = status;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', shared ? `public, max-age=${client}, s-maxage=${shared}` : 'no-store');
  res.end(body);
};
const json = (res, obj, shared) => send(res, 200, JSON.stringify(obj), 'application/json; charset=utf-8', shared);

const ROUTES = new Set(['', 'manifest.json', 'logo.png', 'configure', 'subtitles', 'stream', 'dual']);

export default async function handler(req, res) {
  const baseUrl = `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers['x-forwarded-host'] || req.headers.host}`;
  let path = decodeURIComponent(new URL(req.url, baseUrl).pathname);
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '', 'text/plain');

    // An install address may start with a config segment: /<base64url JSON>/manifest.json
    let config = {};
    const first = path.split('/')[1];
    if (!ROUTES.has(first)) {
      try { config = decode(first); } catch { return send(res, 404, 'not found', 'text/plain'); }
      path = path.slice(first.length + 1) || '/';
    }

    // With a stream addon linked, the addon also asks to be told when a title is opened. It offers
    // no streams of its own: the call is its cue to get that title's subtitles ready.
    if (path === '/manifest.json') {
      const resources = config.src && config.pre !== 0 ? [...manifest.resources, 'stream'] : manifest.resources;
      return json(res, { ...manifest, resources, logo: `${baseUrl}/logo.png` }, 3600);
    }
    const stream = path.match(/^\/stream\/(movie|series)\/([^/]+?)\.json$/);
    if (stream) {
      if (config.src && config.pre !== 0) await later(prepare(stream[1], stream[2], baseUrl, config));
      return json(res, { streams: [] }, 0);
    }
    if (path === '/logo.png') return send(res, 200, logo, 'image/png', 86400, 86400);
    if (path === '/' || path === '/configure') return send(res, 200, page(manifest, baseUrl), 'text/html; charset=utf-8', 3600);

    const subs = path.match(/^\/subtitles\/(movie|series)\/([^/]+?)(?:\/(.*))?\.json$/);
    if (subs) {
      const extra = Object.fromEntries(new URLSearchParams(subs[3] || ''));
      const { subtitles, ttl } = await list(subs[1], subs[2], extra, baseUrl, config);
      return json(res, { subtitles }, ttl);
    }

    const dual = path.match(/^\/dual\/([\w-]+)\.srt$/);
    if (dual) {
      const srt = await file(dual[1]);
      if (!srt) return send(res, 404, 'no subtitles', 'text/plain');
      // The address encodes the exact files and timing, so the result never changes.
      return send(res, 200, srt, 'text/plain; charset=utf-8', 604800, 604800);
    }
    return send(res, 404, 'not found', 'text/plain');
  } catch (err) {
    console.error(err);
    return json(res, { subtitles: [], error: String(err.message || err) });
  }
}
