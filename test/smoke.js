// Runs the addon against the live subtitle API: node test/smoke.js [type] [id]
import { list, build, decode } from '../lib/addon.js';

const [type = 'movie', id = 'tt0441773', filename = ''] = process.argv.slice(2);
const subs = await list(type, id, { filename }, 'http://local');
console.log(`${subs.length} tracks for ${id}`);
for (const s of subs) {
  const { score, srt } = await build(decode(s.url.match(/dual\/(.+)\.srt/)[1]));
  console.log(`\n== ${s.lang}  score ${score.toFixed(2)}  ${srt.length} chars`);
  console.log(srt.split('\n\n').slice(100, 104).join('\n\n'));
}
