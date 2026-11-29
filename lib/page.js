// The install page. Linking a stream addon is optional and happens in the browser:
// the link is packed into the addon's own install address and never stored on the server.
export const page = (manifest, baseUrl) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${manifest.name}</title>
<link rel="icon" href="${baseUrl}/logo.png">
<style>
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 40em; margin: 3em auto; padding: 0 1em; color: #1c1c1e; }
  h1 { font-size: 1.6em; } h2 { font-size: 1.1em; margin-top: 2em; }
  input, select, textarea { width: 100%; padding: .6em; font: inherit; box-sizing: border-box; }
  a.button { display: inline-block; margin: 1em 0 .5em; padding: .6em 1.2em; background: #5b3fd9; color: #fff; border-radius: .4em; text-decoration: none; }
  code { word-break: break-all; background: #f2f2f4; padding: .1em .3em; }
  small { color: #555; }
  header { display: flex; align-items: center; gap: 1em; } header img { width: 72px; height: 72px; }
  pre { background: #1c1c1e; color: #fff; padding: 1em; border-radius: .4em; text-align: center; line-height: 1.7; }
  pre i { color: #ffd866; font-style: normal; }
</style>
<header><img src="${baseUrl}/logo.png" alt=""><h1>${manifest.name}</h1></header>
<p>Chinese and English subtitles on screen together, with optional pinyin. Works on every Stremio client, TVs included.</p>
<pre>而若水波不兴
<i>ér ruò shuǐ bō bù xīng</i>
But if you allow it to settle...</pre>

<h2>Optional: link your stream addon</h2>
<p>Paste the manifest link of the addon you play streams from, for example AIOStreams. The subtitles are then synced to the exact video file you are playing, and matched to its Chinese dub tracks.</p>
<input id="src" placeholder="https://.../manifest.json" autocomplete="off" spellcheck="false">
<p><small>The addon uses this link to find the file you are playing and reads a small part of it. The link is kept inside your install address only. With a link, the addon is also told when you open a title, so it can get that title's subtitles ready before you press play. Leave it empty to install without this. <a href="https://github.com/archie-fox/stremio-dual-subs#privacy">Privacy and self-hosting</a></small></p>

<h2>Optional: more subtitle sources</h2>
<p>Paste the manifest links of subtitle addons you already use, one per line, set up with Chinese and English. Their subtitles are added to the ones this addon finds itself, which helps with newer titles.</p>
<textarea id="subs" rows="3" placeholder="https://.../manifest.json" autocomplete="off" spellcheck="false"></textarea>

<h2>Optional: characters</h2>
<p><select id="zh">
  <option value="">As the subtitle file has them</option>
  <option value="s">Simplified: show every subtitle in Simplified characters</option>
  <option value="t">Traditional: list Traditional subtitles first</option>
</select></p>

<a class="button" id="install" href="#">Install in Stremio</a>
<p>Or paste this into Stremio's addon search box:<br><code id="link"></code></p>

<script>
  const base = ${JSON.stringify(baseUrl)};
  const src = document.getElementById('src');
  const zh = document.getElementById('zh');
  const subs = document.getElementById('subs');
  const update = () => {
    const settings = {};
    if (src.value.trim()) settings.src = src.value.trim();
    if (zh.value) settings.zh = zh.value;
    const links = subs.value.split(/\\s+/).filter((l) => /^https:\\/\\//.test(l));
    if (links.length) settings.subs = links;
    const config = Object.keys(settings).length ? '/' + btoa(JSON.stringify(settings)).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '') : '';
    const url = base + config + '/manifest.json';
    document.getElementById('link').textContent = url;
    document.getElementById('install').href = url.replace(/^https?/, 'stremio');
  };
  src.addEventListener('input', update);
  zh.addEventListener('change', update);
  subs.addEventListener('input', update);
  update();
</script>
</html>`;
