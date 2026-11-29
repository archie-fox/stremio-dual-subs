// Runs the file-reading mode over many titles and prints one line each:
//   SRC=<stream addon manifest link> node test/batch.js [imdb ids...]
// For each title it takes the first stream your stream addon lists, as the addon does when a
// title is opened. This opens that file at your debrid service, so keep the list short.
import { list } from '../lib/addon.js';
import { topStreams } from '../lib/source.js';

const DEFAULT = [
  'tt0441773 Kung Fu Panda', 'tt1302011 Kung Fu Panda 2', 'tt2267968 Kung Fu Panda 3', 'tt2948356 Zootopia', 'tt2294629 Frozen',
  'tt2380307 Coco', 'tt2096673 Inside Out', 'tt0892769 How to Train Your Dragon', 'tt0120762 Mulan', 'tt0245429 Spirited Away',
  'tt0190332 Crouching Tiger, Hidden Dragon', 'tt0299977 Hero', 'tt7605074 The Wandering Earth', 'tt0118694 In the Mood for Love',
  'tt6751668 Parasite', 'tt1375666 Inception', 'tt15398776 Oppenheimer', 'tt6710474 Everything Everywhere All at Once',
  'tt9376612 Shang-Chi', 'tt0903747:1:1 Breaking Bad S01E01', 'tt10919420:1:1 Squid Game S01E01', 'tt13016388:1:1 Three-Body S01E01',
];
const titles = process.argv.length > 2 ? process.argv.slice(2) : DEFAULT;
const src = process.env.SRC;
if (!src) throw new Error('set SRC to your stream addon manifest link');

for (const title of titles) {
  const [id, ...name] = title.split(' ');
  const type = id.includes(':') ? 'series' : 'movie';
  const started = Date.now();
  try {
    const [stream] = await topStreams(src, type, id, 1);
    if (!stream) { console.log(`${id} ${name.join(' ')}: no stream listed`); continue; }
    const { subtitles, info } = await list(type, id, stream, 'http://local', { src });
    const sync = info.syncHit === undefined ? info.video : `${info.synced ? 'synced' : 'NOT synced'} via ${info.syncVia}, hit ${info.syncHit} at ${info.syncOffset} ms${info.syncScale === 1 ? '' : ` x${info.syncScale}`}`;
    console.log(`${id} ${name.join(' ')}: ${subtitles.length} tracks, ${Math.round((Date.now() - started) / 1000)} s | ${sync} | found en ${info.english} zh ${info.chinese} | picture tracks: ${(info.pictureTracks || []).join(', ') || '-'} | variants: ${(info.variants || []).join(', ') || '-'} | ${stream.filename.slice(0, 60)}`);
  } catch (err) {
    console.log(`${id} ${name.join(' ')}: error ${err.message}`);
  }
}
process.exit(0);
