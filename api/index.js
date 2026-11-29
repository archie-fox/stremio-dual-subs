import { manifest, list, build, decode } from '../lib/addon.js';

const send = (res, status, body, type, maxAge) => {
  res.statusCode = status;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', maxAge ? `public, max-age=${maxAge}, s-maxage=${maxAge}` : 'no-store');
  res.end(body);
};
const json = (res, obj, maxAge) => send(res, 200, JSON.stringify(obj), 'application/json; charset=utf-8', maxAge);

export default async function handler(req, res) {
  const baseUrl = `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers['x-forwarded-host'] || req.headers.host}`;
  const path = decodeURIComponent(new URL(req.url, baseUrl).pathname);
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '', 'text/plain');
    if (path === '/manifest.json') return json(res, manifest, 3600);

    const subs = path.match(/^\/subtitles\/(movie|series)\/([^/]+?)(?:\/(.*))?\.json$/);
    if (subs) {
      const extra = Object.fromEntries(new URLSearchParams(subs[3] || ''));
      const subtitles = await list(subs[1], subs[2], extra, baseUrl);
      return json(res, { subtitles }, subtitles.length ? 21600 : 300);
    }

    const dual = path.match(/^\/dual\/([\w-]+)\.srt$/);
    if (dual) {
      const { srt } = await build(decode(dual[1]));
      if (!srt) return send(res, 404, 'no subtitles', 'text/plain');
      return send(res, 200, srt, 'text/plain; charset=utf-8', 604800);
    }

    if (path === '/') {
      const url = `${baseUrl}/manifest.json`;
      return send(res, 200, `<!doctype html><meta charset="utf-8"><title>${manifest.name}</title><body style="font-family:sans-serif;max-width:40em;margin:3em auto"><h1>${manifest.name}</h1><p>${manifest.description}</p><p><a href="${url.replace(/^https?/, 'stremio')}">Install in Stremio</a></p><p>Or paste this into Stremio's addon search box:<br><code>${url}</code></p>`, 'text/html; charset=utf-8', 3600);
    }
    return send(res, 404, 'not found', 'text/plain');
  } catch (err) {
    console.error(err);
    return json(res, { subtitles: [], error: String(err.message || err) });
  }
}
