# Frontend performance observations

## Scope

These are laboratory observations for package version 0.3.4 in a production Next.js consumer using the exact packed package and synthetic assets on the live Sanity CDN. They are not field Web Vitals, a CDN load test or a universal performance guarantee.

Environment: Next.js 16.4.5, React 19.3.1, next-video 2.8.3, Chromium 159, desktop 1280×800/DPR 1 and mobile 390×844/DPR 3. Five cold browser-context samples per route and viewport were run sequentially and interleaved without CPU/network throttling. CDN edge state was uncontrolled. The small WebM fixture was 34,686 bytes. Cross-origin Resource Timing hid encoded CDN body sizes; browser response instrumentation supplied status and content type. LCP variation was wide, so the comparison does not establish an LCP improvement or regression.

## Earlier route comparison (not fully equivalent)

Encoded route JavaScript totals include Next.js, React and the native dependencies; they are not package-only bundle sizes.

| Route | Native baseline | Package | Difference |
|---|---:|---:|---:|
| Image | 141,619 B | 141,723 B | +104 B |
| next-video player | 203,714 B | 218,023 B | +14,309 B |
| next-video background | 137,435 B | 151,911 B | +14,476 B |

The native ordinary Player used next-video's default preload, while the package route explicitly used `preload="none"`. Therefore, this is not a fully matched behavior comparison. The JS totals include the framework and native runtime, and do not isolate package-only JavaScript. The video difference is measurable but its avoidable portion is not established.

A Next.js 16.4.5 Turbopack analyzer run against the exact packed candidate showed separate async groups for `SanityVideo`, `SanityVideoTheme`, and `SanityBackgroundVideoPlayer`. The image dispatcher references its video branch asynchronously; the player and background player remain separate modules. Production browser inspection showed image-only use did not request player-specific chunks. No duplicated player runtime or safely removable source of the route difference was identified, so no player refactor was made.

Initial-versus-deferred byte totals were not captured as a repeatable matched browser measurement. The route-level totals above must not be read as initial JS alone. The tests establish module separation and observed requests, not a byte-for-byte deferred-load budget.

The direct native Player default requested the small fixture before interaction in 5/5 samples; `SanityVideo` with `preload="none"` made no video request before Play in 5/5. Both background routes requested video because autoplay was enabled. This is a behavior observation, not a byte-saving estimate for larger video.

Both image routes selected the same 1080-pixel CDN candidate for the tested 900 CSS-pixel desktop image and returned the same transformed asset for equivalent settings. The browser negotiated AVIF/WebP. A separate hosted crop smoke returned an actual transformed image with verified dimensions and distinct quadrant pixels. Poster and decoded video screenshots showed aligned framing for the synthetic fixture. Controlled media fixtures reported median CLS 0; this is not a page-wide guarantee.

## Current exact-package route-JavaScript smoke

The reconciled 0.4.0 internal validation archive was installed in an isolated Next.js 16.4.5 / React 19.3.1 consumer. Chromium 159 ran one fresh-context sample per route at desktop 1280×800/DPR 1 and mobile 390×844/DPR 3, with browser cache disabled, no CPU throttling, and no controlled network throttling. The sample waited for page load plus 300 ms and summed CDP `Network.loadingFinished.encodedDataLength` for JavaScript requests. These are total route JavaScript encoded bytes, including Next.js, React, and native dependencies; they are not initial-only bytes, package-only bytes, or total wire transfer.

| Route | Encoded JavaScript |
|---|---:|
| Native image | 144,062 B |
| Direct SanityImage | 144,178 B (+116 B) |
| SanityImageOrVideo image branch | 146,250 B (+2,188 B vs native; +2,072 B vs direct) |
| Native Player, fixed poster | 206,676 B |
| SanityVideo Player, fixed poster | 221,709 B (+15,033 B) |
| Native BackgroundPlayer, fixed poster | 139,930 B |
| SanityVideo BackgroundPlayer, fixed poster | 155,152 B (+15,222 B) |
| SanityImageOrVideo mixed route | 224,835 B |

The desktop and mobile totals happened to match in this one-sample run. The media fixture URLs used by that run were invalid (Sanity responses were 400/404), so it did not verify image or poster rendering, playback, media transfer, first frame, LCP, CLS, CPU, hydration, or retained heap. The data is a limited route-JavaScript smoke only. The approximately 15 KB deltas therefore remain unexplained at package-module granularity and are not a complete performance acceptance result. No causal or performance-improvement claim is made. Raw route output and the measurement script are retained outside the package repository in the acceptance evidence directory.

## Web Vitals sample

LCP in milliseconds, median and observed range across five runs:

| Profile | Native image | SanityImage | Native player | SanityVideo | Native background | SanityVideo background |
|---|---:|---:|---:|---:|---:|---:|
| Desktop | 280 (140–468) | 440 (228–1032) | 368 (300–828) | 380 (352–976) | 240 (168–308) | 348 (248–532) |
| Mobile | 196 (184–352) | 236 (144–388) | 592 (484–672) | 752 (364–964) | 264 (172–500) | 444 (160–652) |

The runs are noisy and overlap; no improvement claim is justified. Synthetic page-load LCP is not field LCP or INP. The plugin's intended image loading priority remains caller-controlled. Video and poster loading are independent; autoplay can request video even with `preload="none"`.

## Reproduce the route comparison

The checked-in consumer separates direct components, dispatcher branches, and two poster profiles. For images, compare native Next Image on `/native-image` with direct `SanityImage` on `/sanity-image`; `/image-only` is the `SanityImageOrVideo` image branch. The native image baseline uses the package loader helper to keep the Sanity transformation equivalent, so this is not an independent URL-builder comparison. For fixed posters compare `/native-player` with `/player-equivalent`, and `/native-background` with `/background-equivalent`. For equivalent responsive managed posters compare `/native-player-managed` with `/player-only`, and `/native-background-managed` with `/background-only`. `/media` exercises union dispatch. Supply public URLs for small synthetic assets in a disposable Sanity dataset. Never supply a write token to the browser or this fixture.

From the package root, install the exact tarball into an isolated copy of the consumer and build with the test asset URLs:

```sh
TARBALL=/absolute/path/to/exact-candidate.tgz
BENCH_DIR=$(mktemp -d)
cp -R release-consumers/next-app/. "$BENCH_DIR/"
node - "$BENCH_DIR/package.json" "$TARBALL" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')
const [file, tarball] = process.argv.slice(2)
const pkg = JSON.parse(fs.readFileSync(file, 'utf8'))
pkg.dependencies['@klnap/payload-storage-sanity'] = `file:${path.resolve(tarball)}`
fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`)
NODE
cd "$BENCH_DIR"
npm install --no-audit --no-fund
npx playwright install chromium
export PSS_BENCH_IMAGE_URL='https://cdn.sanity.io/images/PROJECT/DATASET/IMAGE.jpg'
export PSS_BENCH_VIDEO_URL='https://cdn.sanity.io/files/PROJECT/DATASET/VIDEO.webm'
export PSS_BENCH_POSTER_URL='https://cdn.sanity.io/images/PROJECT/DATASET/POSTER.jpg'
export PSS_BENCH_VIDEO_MIME='video/webm'
npm run build
npx next analyze --experimental-app-only --output --snapshot media
npx next analyze export --snapshot media --route /sanity-image > sanity-image.jsonl
npx next analyze export --snapshot media --route /image-only > image-dispatcher.jsonl
npm run start -- -p 4800 > next.log 2>&1 &
NEXT_PID=$!
PSS_BENCH_BASE_URL=http://127.0.0.1:4800 node scripts/benchmark-media.mjs > results.json
kill "$NEXT_PID"
```

Replace the example URLs with the task-owned fixture URLs. The checked-in consumer declares Playwright as a development dependency; do not install it ad hoc. The script runs five samples per route and desktop/mobile profile by default; set `PSS_BENCH_SAMPLES` to change this. It records route timing, script transfer/encoded sizes, selected image URL and dimensions, video state, media response headers, LCP, CLS and console errors. Save `results.json` with the package checksum and environment notes. Close the test dataset resources after the run. Network/cache variability remains and the script does not claim field metrics.

Before collecting samples, the runner requires all three fixture URLs and checks their Sanity CDN response status and MIME type. Chromium must decode the 640×480 image and poster and present a frame from the video with valid dimensions and duration; any failed check aborts before benchmark runs.

The hosted test used low-volume synthetic requests only. It did not test CDN edge consistency, production-scale concurrency, field users, CPU-constrained devices, or large video startup. Sanity image transformation and CDN delivery, browser decoding, Next.js runtime and next-video/Media Chrome are upstream work. No measurable plugin-owned image overfetch was found in the tested cases; the route-level video JavaScript overhead remains measurable and is not claimed to be zero. A matched preload comparison, controlled network/CPU profiles, and separate initial/deferred byte measurements remain outstanding.
