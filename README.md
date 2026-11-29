# Dual Subs 中文+English

A Stremio addon that shows Chinese and English subtitles at the same time, with optional pinyin.

Stremio can only display one subtitle track. This addon finds a Chinese and an English subtitle file for the title, syncs them to each other, and serves them as a single merged track. It works on any Stremio client, including TVs.

```
而若水波不兴
ér ruò shuǐ bō bù xīng
But if you allow it to settle...
```

## Install

Paste this into the addon search box in Stremio:

```
https://stremio-dual-subs-gules.vercel.app/manifest.json
```

Then start playing something and open the subtitle menu. The addon adds these tracks:

| Track | Lines |
| --- | --- |
| 双语 简体+English | Simplified Chinese, English |
| 双语 繁體+English | Traditional Chinese, English |
| 三行 简体+拼音+English | Simplified Chinese, pinyin, English |
| 三行 繁體+拼音+English | Traditional Chinese, pinyin, English |
| 双语 中英 (原版) | A file that was already bilingual |

No account, API key or configuration is needed.

## How it works

- Subtitles come from the legacy OpenSubtitles REST API, which needs no key and carries Chinese tracks.
- The English file is the timing reference. If Stremio sends the video hash, an English file made for that exact video is preferred.
- Each Chinese file is aligned to the English one by searching for the offset and frame-rate scale that give the most overlap. Files that still overlap poorly are for a different cut or film and are dropped.
- Pinyin is generated from the Chinese line with [pinyin-pro](https://github.com/zh-lx/pinyin-pro).

## Limits

- Coverage follows the legacy OpenSubtitles database: good for well-known titles, thin for recent ones. With no Chinese file, no tracks appear.
- Timing follows the English subtitle file, not your exact video. Use the subtitle delay control if it is off.
- Pinyin sometimes picks the wrong reading for characters with several.
- The API is called with its shared test user agent, so heavy traffic may be rate-limited. If you plan to run this for many users, register your own user agent with OpenSubtitles and set it in `lib/opensubs.js`.

## Development

Requires Node 20 or later.

```bash
npm install
npm test        # runs the addon against the live API for Kung Fu Panda
node dev.js     # serves http://127.0.0.1:7777/manifest.json
```

Stremio desktop accepts the local address, so you can test before deploying. Check another title with `node test/smoke.js movie tt0190332` or `node test/smoke.js series tt0903747:1:1`.

| File | Role |
| --- | --- |
| `api/index.js` | HTTP routes: manifest, subtitle list, merged file |
| `lib/addon.js` | Picks subtitle pairs and builds the tracks |
| `lib/opensubs.js` | OpenSubtitles search and download |
| `lib/subs.js` | SRT/ASS parsing, alignment, merging |

## Deploy

The addon is a single serverless function and deploys to Vercel as is:

```bash
vercel deploy --prod
```

Your manifest link is then `https://<your-project>.vercel.app/manifest.json`.
