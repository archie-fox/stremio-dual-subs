// A small key-value cache, kept in memory. That is all a long-running server needs.
// Serverless hosts start many short-lived copies, so there the cache must also live outside the
// process. Vercel is the one such host supported: its Runtime Cache is used when the code runs
// there, through an optional package that other hosts never load.
import { createHash } from 'node:crypto';

const memory = new Map();
const MAX_ITEMS = 500;

const remote = process.env.VERCEL
  ? import('@vercel/functions').then((m) => ({ cache: m.getCache({ namespace: 'dualsubs' }), waitUntil: m.waitUntil })).catch(() => null)
  : null;

export const keyOf = (...parts) => createHash('sha1').update(JSON.stringify(parts)).digest('hex');

export async function get(key) {
  const hit = memory.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const r = await remote;
  if (!r) return null;
  try {
    const value = await r.cache.get(key);
    return value ?? null;
  } catch {
    return null;
  }
}

export async function set(key, value, ttl) {
  if (memory.size >= MAX_ITEMS) memory.delete(memory.keys().next().value);
  memory.set(key, { value, until: Date.now() + ttl * 1000 });
  const r = await remote;
  if (r) await r.cache.set(key, value, { ttl }).catch(() => {});
}

// Lets work continue after the response has been sent. On Vercel the function would otherwise
// be frozen. On a plain server the promise simply keeps running.
export async function later(promise) {
  const safe = promise.catch(() => {});
  const r = await remote;
  if (r) r.waitUntil(safe);
}
