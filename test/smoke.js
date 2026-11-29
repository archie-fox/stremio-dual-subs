// Runs the addon against the live subtitle API:
//   node test/smoke.js [type] [id] [video filename] [video size]
// Set SRC to a stream addon manifest link to also test reading the video file.
import { list, build, decode } from '../lib/addon.js';

const [type = 'movie', id = 'tt0441773', filename = '', videoSize = ''] = process.argv.slice(2);
const started = Date.now();
const { subtitles: subs } = await list(type, id, { filename, videoSize }, 'http://local', { src: process.env.SRC });
console.log(`${subs.length} tracks for ${id} in ${Date.now() - started} ms`);
for (const s of subs) {
  const { srt } = await build(decode(s.url.match(/dual\/(.+)\.srt/)[1]));
  console.log(`\n== ${s.lang}  ${srt.length} chars`);
  console.log(srt.split('\n\n').slice(100, 102).join('\n\n'));
}
