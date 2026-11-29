<img src="assets/logo.png" width="96" alt="">

# Dual Subs

A Stremio addon that shows Chinese and English subtitles at the same time, with optional pinyin.

Stremio can only display one subtitle track. This addon finds a Chinese and an English subtitle file for the title, syncs them to each other, and serves them as a single merged track. It works on any Stremio client, including TVs.

```
而若水波不兴
ér ruò shuǐ bō bù xīng
But if you allow it to settle...
```

## At a glance

**What you get**

- Three subtitle tracks in Stremio's menu: **Chinese + English**, **Chinese+Pinyin+EN**, **Chinese**.
- Works on every Stremio client, TVs included. No account or API key.
- Movies and series. Simplified and Traditional subtitles.
- Chinese and English lines are matched by timing, from separate human-made subtitle files. Nothing is machine translated.
- Pinyin tuned for spoken Mandarin: 谁 is shéi, neutral tones, 儿 endings.
- Up to three variants per track when a film has several Chinese versions. The best match is first.

**With a stream addon linked (optional)**

- Subtitles are synced to the exact video file you play.
- The variant that matches the file's Chinese dub is listed first.
- Subtitles are prepared when you open a title, so they load in under a second once you press play.

**Settings**

| Setting | Where | What it does |
| --- | --- | --- |
| Stream addon link | Install page | Turns on file sync, dub matching and prepare-ahead. Optional. See [Privacy](#privacy). |
| `PORT`, `HOST` | Self-hosting | Where your own copy listens. |
| `OPENSUBTITLES_USER_AGENT` | Self-hosting | Your own OpenSubtitles user agent, for busy instances. |

There is nothing else to configure. Subtitle size, colour and delay are Stremio's own settings.

## Install

Open the install page and click **Install in Stremio**:

```
https://stremio-dual-subs-gules.vercel.app
```

That is a small public instance on a free plan, fine for trying the addon. For regular use, [run your own copy](#run-your-own-copy). It takes about two minutes and is free.

Then start playing something and open the subtitle menu. The addon adds three tracks:

| Track | Lines |
| --- | --- |
| Chinese + English | Chinese, English |
| Chinese+Pinyin+EN | Chinese, pinyin, English |
| Chinese | Chinese only |

When a film has more than one Chinese version (for example a Shanghai dub and a Taiwan dub, or Simplified and Traditional), each track has up to three variants. The first is the best match. If the words do not match what you hear, pick the track again and choose the next variant.

No account or API key is needed.

### Linking a stream addon (optional)

Stremio tells a subtitle addon only the title, file name and file size. It never passes on the video or its audio. So by default the addon syncs to a downloaded English subtitle file, which can be off when your video has a longer intro or is a different cut.

If you paste your stream addon's manifest link (for example AIOStreams) on the install page, the addon can find the file you are playing and read a small part of it, about 1 MB. That gives it:

- **Exact sync.** The file's own built-in subtitle tracks say when every line appears, so the merged tracks land on the same moments.
- **Dub matching.** Built-in tracks are named after their dub, for example 上译国配简中. The addon compares the width of each built-in line with the text length in each downloaded file. The file with the same wording stands out and is listed first, in the order of the video's audio tracks.

Limits of this mode:

- It needs a Matroska (.mkv) file with built-in subtitle tracks. Dub matching needs bitmap (PGS) tracks that name their dub. Without them the addon falls back to the default behaviour.
- The addon cannot see which audio track you selected, so it offers a variant per dub and you choose.
- Finding and reading the file takes 10 to 20 seconds. To hide that, the addon starts when you open a title's page, for the first stream in the list, so the tracks are usually ready by the time the video starts. Results are kept for 30 days, so later plays are instant. Picking another stream means waiting once.
- See [Privacy](#privacy) before linking a stream addon on an instance you do not run.

## How it works

- Subtitles come from the legacy OpenSubtitles REST API, which needs no key and carries Chinese tracks.
- An English file is the timing reference. Without a linked stream addon, the addon picks the one whose name best matches your video file (release group, source such as BluRay or WEB). If no file is named for your release, the pick must agree in timing with another English file, which filters out files made for a different cut.
- With a linked stream addon, the English file is instead synced to the times of the video's built-in subtitle lines, read from the file's index with HTTP range requests.
- Each Chinese file is aligned to the English one by searching for the offset and frame-rate scale that give the most overlap. Files that still overlap poorly are for a different cut or film and are dropped.
- Promo lines inserted by uploaders are removed.
- Pinyin is generated from the Chinese line. See [Pinyin](#pinyin).

## Pinyin

The pinyin line is worked out from the Chinese line, not translated from English. Many characters have more than one reading (行 is xíng in 不行 and háng in 银行), so a character-by-character lookup is often wrong. `lib/pinyin.js` does this:

1. **Words, not characters.** [pinyin-pro](https://github.com/zh-lx/pinyin-pro) splits the line into dictionary words and reads each word whole, with its larger modern-Chinese dictionary loaded. That also gives neutral tones: péng you, not péng yǒu.
2. **Traditional text.** Each traditional character is read through its simplified form, so the same word dictionary applies. Where two traditional characters share one simplified form, the traditional one decides (乾 gān, 幹 gàn, 隻 zhī, 著 as 着).
3. **Spoken readings.** About 400 dialogue words are listed as they are said, where dictionaries give the formal reading: 谁 shéi, 东西 dōng xi, 告诉 gào su, 还给 huán gěi.
4. **Grammar words.** A few characters depend on the words around them, so they have rules: 得 (děi "must", de after a verb, dé "obtain"), 地 (de after an adverb), 了 (le, or liǎo in 受不了), 只 (zhǐ "only", zhī after a number), 干, 教, 还.
5. **儿 endings** join the syllable before: nǎr, yì diǎnr. Words such as 儿子 and 女儿 keep ér.

`npm test` scores this against 225 phrases in `test/pinyin-cases.js`. The plain lookup got 77 of the first 112 right; this gets all 225. On a full film, about 8% of Simplified lines and 44% of Traditional lines changed. It is still rule-based, so rare words and names can be wrong.

## Limits

- Coverage follows the legacy OpenSubtitles database: good for well-known titles, thin for recent ones. With no Chinese file, no tracks appear.
- Without a linked stream addon, a dub transcript is only recognised when the subtitle file names it, and timing follows a subtitle file. Use the subtitle delay control if it is off.
- Pinyin can still pick the wrong reading for rare words and names.
- The API is called with its shared test user agent, so heavy traffic may be rate-limited. If you run this for many users, register your own user agent with OpenSubtitles and set `OPENSUBTITLES_USER_AGENT`.

## Privacy

Without a linked stream addon, the server sees only what Stremio sends every subtitle addon: the title's IMDb id, the file name and the file size.

With a linked stream addon:

- Your stream addon link is part of your install address, so every request carries it. Anyone holding that link can list your streams, and with a debrid setup, play them from your account. Treat the install address like a password.
- The addon's code does not store or log the link. But whoever runs the server can see it, for example in the host's request logs. Only link a stream addon on an instance you trust, or run your own.
- With a link, Stremio also tells the addon each time you open a title's page, not only when you play. The addon then asks your stream addon for that title and opens the first stream's file, as playing it would. With a debrid service this can add the file to your debrid history even if you do not watch it.
- The video file is read from the server, not from your device. Some debrid services limit how many IP addresses may use an account at once. A self-hosted copy on your home network avoids this.

## Run your own copy

Stremio addons are web services: the app on your TV calls the addon over the internet, so the code has to run on a server somewhere. It does not have to be this one.

The addon is a plain Node server with no build step. Nothing in it needs Vercel: that is just the easiest free host. `api/index.js` and `vercel.json` are the only Vercel-specific files, and the one Vercel package is optional.

**Vercel (free, works on every device)**

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Farchie-fox%2Fstremio-dual-subs)

Click the button, sign in, and deploy. Your install page is then `https://<your-project>.vercel.app`. `vercel.json` pins the function to Sydney (`syd1`); change `regions` to one near you.

**Docker**

```bash
docker build -t dual-subs .
docker run -p 7777:7777 dual-subs
```

**Node**

```bash
npm install
npm start
```

Both serve `http://127.0.0.1:7777`. Stremio only accepts plain `http` addons from `127.0.0.1`, so this works for Stremio on the same computer. For a TV or phone, put the server behind HTTPS (a reverse proxy or a tunnel), or use Vercel.

| Setting | Default | Meaning |
| --- | --- | --- |
| `PORT` | `7777` | Port to listen on |
| `HOST` | `127.0.0.1` (`0.0.0.0` in Docker) | Address to listen on |
| `OPENSUBTITLES_USER_AGENT` | shared test agent | Your own registered OpenSubtitles user agent |

## Development

Requires Node 20 or later.

```bash
npm install
npm test        # scores the pinyin, then runs the addon against the live API for Kung Fu Panda
npm start       # serves http://127.0.0.1:7777
```

Other titles and the file-reading mode:

```bash
node test/smoke.js series tt0903747:1:1
SRC=<stream addon manifest link> node test/smoke.js movie tt0441773 "<video file name>" <video size in bytes>
```

| File | Role |
| --- | --- |
| `lib/handler.js` | HTTP routes: install page, manifest, logo, subtitle list, merged file |
| `server.js` | Standalone server for local use, Docker and self-hosting |
| `api/index.js`, `vercel.json` | Vercel entry point and settings. Not used elsewhere |
| `lib/addon.js` | Picks subtitle pairs, syncs them and builds the tracks |
| `lib/opensubs.js` | OpenSubtitles search and download |
| `lib/subs.js` | SRT/ASS parsing, alignment, merging |
| `lib/pinyin.js` | Pinyin for a Chinese line: word dictionary plus rules for spoken Mandarin |
| `lib/source.js` | Finds the playing file through the linked stream addon |
| `lib/mkv.js` | Reads a Matroska file's tracks and subtitle timing over range requests |
| `lib/cache.js` | Result cache: in memory, plus the host's shared cache on Vercel |
| `lib/page.js` | The install page |

## Licence

MIT. Subtitles come from OpenSubtitles and belong to their authors.
