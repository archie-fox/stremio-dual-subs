// Finds the address of the video being played by asking the user's own stream addon.
// Stremio tells a subtitle addon only the file name and size, so those are the match keys.
// The stream list is slow to fetch (several seconds), so one answer is shared for a minute.
const lists = new Map();
export function fetchStreams(source, type, id) {
  if (!/^https:\/\//.test(source || '')) return Promise.resolve([]);
  const url = `${source.replace(/\/manifest\.json.*$/, '')}/stream/${type}/${encodeURIComponent(id)}.json`;
  const hit = lists.get(url);
  if (hit && hit.until > Date.now()) return hit.streams;
  const streams = fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20000) })
    .then((res) => (res.ok ? res.json() : {}))
    .then((body) => body.streams || [])
    .catch(() => { lists.delete(url); return []; });
  if (lists.size > 50) lists.clear();
  lists.set(url, { streams, until: Date.now() + 60000 });
  return streams;
}

export async function findStream(source, type, id, extra) {
  if (!extra.filename && !extra.videoSize) return null;
  const streams = await fetchStreams(source, type, id);
  const match = streams.find((s) => {
    const hints = s.behaviorHints || {};
    const sameSize = extra.videoSize && String(hints.videoSize) === String(extra.videoSize);
    const sameName = extra.filename && hints.filename === extra.filename;
    return s.url && (extra.videoSize && extra.filename ? sameSize && sameName : sameSize || sameName);
  });
  return match?.url || null;
}

// The stream the user is most likely to play: the first one that names its file.
export async function topStream(source, type, id) {
  const streams = await fetchStreams(source, type, id);
  const s = streams.find((x) => x.url && x.behaviorHints?.filename && x.behaviorHints?.videoSize);
  return s ? { filename: s.behaviorHints.filename, videoSize: String(s.behaviorHints.videoSize) } : null;
}
