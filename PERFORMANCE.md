# Performance

This document records historical laboratory observations and their limitations.

The main frontend comparison and Vercel fixture used `@klnap/payload-storage-sanity` version 0.3.4. A separate limited route-JavaScript smoke used a reconciled internal 0.4.0 archive, and the native processing smoke used the in-development server processor. These historical measurements do not establish the performance of the final 0.6.0 release.

They are not field Web Vitals, production service-level measurements, or universal performance guarantees.

## Release candidate Admin

Compared the recovered serializer-fixed candidate with the deferred editors in the same Payload sandbox. Both used Next.js 16.4.6 production builds with Turbopack, Payload 3.94.1, Chromium 159, browser processing, internal transport, the same database and Sanity assets, and no throttling. Each route started in a fresh authenticated browser context. DevTools recorded encoded transfer bytes and script parse events. The totals include the shared Payload, Next.js, and React runtime.

| Initial view               |    Before |     After |    Change |
| -------------------------- | --------: | --------: | --------: |
| Media gallery              | 982,958 B | 900,466 B | −82,492 B |
| Image document             | 982,958 B | 900,466 B | −82,492 B |
| Relation form              | 982,958 B | 900,466 B | −82,492 B |
| Video document with poster | 982,958 B | 975,666 B |  −7,292 B |

The gallery, image and relation routes went from 15 to 17 requested and parsed scripts while transferring 8.4% fewer JavaScript bytes. The video document reached 19 scripts once its optional themed player had loaded. The two themed player chunks contributed 75,200 transferred bytes. In another run the video form finished its initial observation before those chunks arrived, so the same 75,200 bytes appeared during the first drawer observation. Script parsing and transfer were recorded separately. Per-module execution time was outside the scope of this sample.

The first image drawer requested 8,007 B of editor JavaScript, and the first video drawer requested 12,345 B once the player was available. Reopening either editor requested no additional editor JavaScript. Production inspection found the Mediabunny code in the video-processing Worker graph. The gallery, image and video documents, relation form, and image and video editor openings made no request for that Worker.

The first drawer shell became observable in approximately 100–300 ms in most samples. After the change, observed cold completion took 653–1,005 ms for the image editor and 979–1,518 ms for the video editor. Warm completion took 128–274 ms for the image and 431–705 ms for the video. The previous video drawer exposed actions before its complete initial preview was ready, so the earlier action-visible timing has a different completion condition. These are individual local observations that include browser automation and media latency.

Initial gallery traffic contained nine CDN image responses in each arm. The image document fetched a sized preview and its background, and requested the 768,205 B editing image only after opening the editor. The video document requested poster imagery and no video bytes before the drawer opened. In one matched 1.8 s opening window, the video editor received 532,617 B of Range data before the change and 146,874 B after it. Another run transferred more bytes in the new editor because it remained open until the required preview was ready. Range totals vary with buffering, cache state and the timing of cancellation.

With editor chunks delayed, each drawer opened with one status indicator and zero visible editing actions. Both could close during the delay and reopen successfully. The hidden poster decoder count returned to zero after closing. The frame strip starts on scrub demand and releases its decoder when sampling ends or the editor closes.

The closure run cross-checked the Turbopack module graph against Chromium script transfer, parsing, and execution coverage. The Admin includes small preparation dispatch and frame helpers. The browser video conversion Worker payload contains Mediabunny, and the optional AAC encoder remains a separate Worker-side import. The image editor, combined video crop and poster editor, and themed player each have deferred client outputs. This implementation samples poster thumbnails on scrub and has no separate waveform generator. The populated article relation transferred 914,976 B of JavaScript including its relation controls, compared with 900,466 B for the earlier unpopulated relation form.

## Environment

The measurements used the exact packed package in a production Next.js consumer with synthetic assets on the live Sanity CDN.

| Component                  | Version or configuration                          |
| -------------------------- | ------------------------------------------------- |
| Package                    | 0.3.4                                             |
| Next.js                    | 16.4.5                                            |
| React                      | 19.3.1                                            |
| next-video                 | 2.8.3                                             |
| Browser                    | Chromium 159                                      |
| Desktop                    | 1280 × 800, DPR 1                                 |
| Mobile                     | 390 × 844, DPR 3                                  |
| Samples                    | Five cold browser contexts per route and viewport |
| CPU and network throttling | None                                              |
| Video fixture              | WebM, 34,686 bytes                                |

Runs were performed sequentially and interleaved.

CDN edge state was uncontrolled.

Cross-origin Resource Timing did not expose encoded CDN body sizes. Browser response instrumentation supplied response status and content type.

## Route JavaScript

Encoded route JavaScript totals:

| Route            | Native baseline |   Package | Difference |
| ---------------- | --------------: | --------: | ---------: |
| Image            |       141,619 B | 141,723 B |     +104 B |
| Video player     |       203,714 B | 218,023 B |  +14,309 B |
| Background video |       137,435 B | 151,911 B |  +14,476 B |

These totals include Next.js, React, and native dependencies. They are not isolated package bundle sizes.

The ordinary native player used next-video's default preload behavior, while the package route explicitly used `preload="none"`.

The comparison is therefore not fully behavior-matched.

The video route differences are measurable, but their avoidable portion was not established.

## Historical 0.4.0 route-JavaScript smoke

The reconciled 0.4.0 internal validation archive was installed in an isolated Next.js 16.4.5 / React 19.3.1 consumer. Chromium 159 ran one fresh-context sample per route at desktop 1280×800/DPR 1 and mobile 390×844/DPR 3, with browser cache disabled, no CPU throttling, and no controlled network throttling. The sample waited for page load plus 300 ms and summed CDP `Network.loadingFinished.encodedDataLength` for JavaScript requests. These are total route JavaScript encoded bytes, including Next.js, React, and native dependencies; they are not initial-only bytes, package-only bytes, or total wire transfer.

| Route                                      |                                 Encoded JavaScript |
| ------------------------------------------ | -------------------------------------------------: |
| Native image                               |                                          144,062 B |
| Direct SanityImage                         |                                 144,178 B (+116 B) |
| SanityImageOrVideo image branch            | 146,250 B (+2,188 B vs native; +2,072 B vs direct) |
| Native Player, fixed poster                |                                          206,676 B |
| SanityVideo Player, fixed poster           |                              221,709 B (+15,033 B) |
| Native BackgroundPlayer, fixed poster      |                                          139,930 B |
| SanityVideo BackgroundPlayer, fixed poster |                              155,152 B (+15,222 B) |
| SanityImageOrVideo mixed route             |                                          224,835 B |

The desktop and mobile totals happened to match in this one-sample run. The media fixture URLs used by that run were invalid (Sanity responses were 400/404), so it did not verify image or poster rendering, playback, media transfer, first frame, LCP, CLS, CPU, hydration, or retained heap. The data is a limited route-JavaScript smoke only. The approximately 15 KB deltas therefore remain unexplained at package-module granularity and are not a complete performance acceptance result. No causal or performance-improvement claim is made. Raw route output and the measurement script are retained outside the package repository in the acceptance evidence directory.

## Module isolation

A Next.js 16.4.5 Turbopack analyzer run against the exact packed candidate showed separate asynchronous groups for:

- `SanityVideo`
- `SanityVideoTheme`
- `SanityBackgroundVideoPlayer`

Route-scoped graph exports showed asynchronous access to the video branch from the image/video dispatcher.

The ordinary player and background player remained separate modules.

In the recorded production browser run:

- The image-only route did not request player-specific chunks.
- Each video route requested its selected native implementation.

No duplicated player runtime or other removable source of the approximately 14 KB video route difference was confirmed.

Initial and deferred byte totals were not captured as a repeatable matched measurement.

The evidence establishes module separation and observed requests, not a byte-for-byte deferred-load budget.

## Video requests

| Scenario                                        | Requests before playback |
| ----------------------------------------------- | ------------------------ |
| Native ordinary player with its default preload | 5/5 samples              |
| SanityVideo with `preload="none"`               | 0/5 samples before Play  |
| Native background player with autoplay          | Video requested          |
| SanityVideo background mode with autoplay       | Video requested          |

The ordinary-player comparison used different preload settings.

These observations establish the tested loading behavior, not a quantified bandwidth improvement attributable exclusively to the package.

Autoplay can request video even when `preload="none"` is configured.

Video and poster loading are independent.

## Image delivery

For the tested desktop image rendered at 900 CSS pixels, both image routes selected the same 1080-pixel CDN candidate and returned equivalent transformed assets.

The browser negotiated AVIF or WebP delivery.

A separate hosted crop smoke test returned a transformed image with verified dimensions and distinct quadrant pixels.

Recorded poster and decoded-video screenshots showed aligned framing for the synthetic fixture.

Controlled media fixtures reported median CLS of zero. This does not establish a page-wide CLS guarantee.

## Largest Contentful Paint

Median and observed range in milliseconds across five samples:

| Profile |  Native image |    SanityImage | Native player |   SanityVideo | Native background | SanityVideo background |
| ------- | ------------: | -------------: | ------------: | ------------: | ----------------: | ---------------------: |
| Desktop | 280 (140–468) | 440 (228–1032) | 368 (300–828) | 380 (352–976) |     240 (168–308) |          348 (248–532) |
| Mobile  | 196 (184–352) |  236 (144–388) | 592 (484–672) | 752 (364–964) |     264 (172–500) |          444 (160–652) |

Variation was wide and the observed ranges overlap.

The comparison does not establish an LCP improvement or regression.

Synthetic page-load LCP is not field LCP or INP.

## Reproduction

The historical results above used the fixtures and dependency versions available at the time. Reproducing those exact measurements requires their original tarball, route implementations, and environment. The current checked-in benchmark uses the following route mapping and preflight; a new run is not a reproduction of historical numbers unless all conditions match.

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

Replace the example URLs with the task-owned fixture URLs. The checked-in consumer declares Playwright as a development dependency; do not install it ad hoc. The script runs five samples per route and desktop/mobile profile by default; set `PSS_BENCH_SAMPLES` to change this. It records route timing, script transfer/encoded sizes, selected image URL and dimensions, video state, media response headers, LCP, CLS and console errors. Save `results.json` with the package checksum and environment notes. Remove only test-owned resources after the run. Network/cache variability remains and the script does not claim field metrics.

Before collecting samples, the runner requires all three fixture URLs and checks their Sanity CDN response status and MIME type. Chromium must decode the 640×480 image and poster and present a frame from the video with valid dimensions and duration; any failed check aborts before benchmark runs.

The benchmark is an explicit performance investigation, not a routine package or UI verification requirement. Preserve the exact tarball checksum, dependency versions, browser version, and raw evidence.

## Limitations

The recorded measurements do not establish:

- Current-version performance.
- Production-scale concurrency.
- CDN edge consistency.
- Field Web Vitals.
- Performance on CPU-constrained devices.
- Large-video startup behavior.
- Matched ordinary-player preload behavior.
- Separate repeatable initial and deferred JavaScript totals.
- Zero package integration overhead.
- Universal image or video bandwidth savings.

Sanity image transformation and CDN delivery, browser decoding, Next.js runtime, and next-video/Media Chrome are upstream work.

No measurable package-owned image overfetch was found in the tested scenarios.

The recorded video route JavaScript overhead remains measurable.

Future comparisons should use equivalent behavior, controlled CPU and network conditions, separate initial and deferred resource accounting, and exact packed artifacts.

## Local native processing smoke measurements

The following were single-run measurements of the in-development server processor on Linux x64 with Bun 1.4.4, Sharp 0.35.5, and Ubuntu FFmpeg and ffprobe 8.0.1-3ubuntu2. The video was a local 2880 × 2160 H.264 MP4 with linked timecode metadata. The image was a generated 2048 × 1536 PNG. Runs measured local preparation and writing the result to disk. They did not involve HTTP requests, PostgreSQL, or Sanity uploads.

| Operation                   |        Input | Result                       | Preparation wall time | Peak RSS reported by `time` |
| --------------------------- | -----------: | ---------------------------- | --------------------: | --------------------------: |
| Optional video optimization | 11,257,700 B | Original retained            |                243 ms |                  77,284 KiB |
| Video crop                  | 11,257,700 B | 1440 × 1080 MP4, 2,756,267 B |             11,834 ms |                 561,416 KiB |
| Poster at 2 seconds         | 11,257,700 B | 1280 × 960 JPEG, 24,875 B    |              2,117 ms |                 186,764 KiB |
| PNG crop                    |     45,345 B | 1024 × 768 PNG, 12,066 B     |                 43 ms |                  76,060 KiB |

Independent ffprobe inspection confirmed a 7.340667-second H.264 crop with BT.709 color tags, and FFmpeg decoded the complete output. The crop deliberately omitted linked timecode. The original video checksum was unchanged. For the crop, the source and result accounted for about 13.4 MiB of temporary file contents held together. Filesystem overhead and concurrent disk usage were not measured.

Peak RSS is the process-tree high-water figure reported by the measurement tool. These measurements do not separate the Payload process from each child, establish concurrency or throughput, or predict Vercel execution time, cost, or memory usage.

## Vercel deployment footprint

Measured December 4, 2026 on Linux x64. These are local Vercel Build Output API artifacts for a small Payload application. The earlier **238,273,862-byte** measurement used a readiness route with a minimal Payload stand-in. This fixture uses Payload’s real REST catch-all and PostgreSQL adapter.

### Reproduction and accounting

- Create five clean Next.js applications with the same static landing page, `withPayload()` wrapper, dynamic Node.js `/api/[...slug]` route with all six Payload REST handlers, PostgreSQL adapter, one upload collection, and the default auth collection. Disable upload cleanup in all plugin arms.
- Use Node.js **26.13.1**, npm **11.20.0**, Vercel CLI **65.11.0**, Next.js **16.4.5** with Turbopack, React and React DOM **19.3.1**, and Payload, `@payloadcms/next` and `@payloadcms/db-postgres` **3.94.1**. Install with independent lockfiles and empty `node_modules` directories. Payload resolves the same `range-parser` and `undici` versions in all arms. Adding the plugin graph caused npm to install an additional version of each.
- Build and run `npm pack` for `@klnap/payload-storage-sanity@0.3.4`, then use that tarball in the four plugin arms. The measured tarball had SHA-256 `77837f67c248e2039db24255bd22280badecda0eebfc1bdffbbff391c0a24fff`. Pin `@sanity/client` to **8.17.0** and the Payload plugin peers and cloud storage adapter to **3.94.1**. Pin Sharp to **0.35.5** in the resolved graph. List it as a direct dependency in the server image arms only. All arms resolve the same Next.js optional Sharp dependency and its Linux x64 libvips package **1.3.4**. Omit the plugin in A, use the portable root in B, and use `/server` in C–E.
- Stage the native CLI kit only for D and E. Use the catch-all include shown in the [README](./README.md#vercel-deployment). With local-only Vercel project settings, run `VERCEL_ANALYZE_BUILD_OUTPUT=1 VERCEL_SUPPORT_LARGE_FUNCTIONS=0 vercel build --standalone --prod --non-interactive` in each fixture. Read `.vercel/output/functions`, `.vc-config.json`, and the corresponding Next.js NFT manifests. The `--standalone` flag is the Vercel CLI option that materializes the function files.
- Sum regular file bytes by destination path, including function-local metadata. A hard-linked file under two deployment paths counts twice. Count symlinks as entries without charging the target’s contents again. Function aliases point at one existing function. The sum excludes static assets outside functions, ZIP headers, compression, and hosted runtime layers.
- Attribute external files by package path. For minified server chunks, attribute generated byte ranges to the source named by their Turbopack source map. Charge unmapped ranges and function configuration to generated code. The byte totals reconcile exactly. Source-map attribution within minified chunks is an estimate.

### Function footprints

Headroom uses a conservative **250,000,000-byte** ceiling. The [Vercel documentation](https://vercel.com/docs/functions/limitations) describes a 250 MB uncompressed limit including runtime layers. CLI 65.11.0 divides its totals by 1,048,576 while labeling them “MB” and traverses directory symlinks. Its estimate is consequently higher than the regular-file inventory.

| Configuration                |   API bytes |         MB |        MiB | Added bytes vs A | Headroom, bytes |
| ---------------------------- | ----------: | ---------: | ---------: | ---------------: | --------------: |
| Plain Payload                |  28,426,321 |  28.426321 |  27.109452 |                0 |     221,573,679 |
| Browser                      |  28,933,811 |  28.933811 |  27.593432 |          507,490 |     221,066,189 |
| Server image / browser video |  29,005,375 |  29.005375 |  27.661681 |          579,054 |     220,994,625 |
| Browser image / server video | 243,778,467 | 243.778467 | 232.485263 |      215,352,146 |       6,221,533 |
| Full server                  | 243,778,443 | 243.778443 | 232.485240 |      215,352,122 |       6,221,557 |

The API route was the largest function in every arm. Each build emitted two unique function directories and 15 function aliases. The deployment function totals sum the two real directories. The CLI estimate is for the API route only.

| Arm | API entries | Native kit and Sharp binary bytes | All function entries | All function bytes |         MB |        MiB | CLI API bytes |
| --- | ----------: | --------------------------------: | -------------------: | -----------------: | ---------: | ---------: | ------------: |
| A   |         575 |                        19,127,269 |                  762 |         30,529,320 |  30.529320 |  29.115028 |    28,634,339 |
| B   |         581 |                        19,127,269 |                  768 |         31,036,810 |  31.036810 |  29.599009 |    29,141,829 |
| C   |         590 |                        19,127,269 |                  777 |         31,108,374 |  31.108374 |  29.667257 |    29,844,852 |
| D   |         600 |                       233,900,168 |                  787 |        245,881,659 | 245.881659 | 234.491023 |   244,617,944 |
| E   |         600 |                       233,900,168 |                  787 |        245,881,635 | 245.881635 | 234.491000 |   244,617,920 |

The native column counts all files in the native platform packages and the FFmpeg kit, including their accompanying metadata and license notices. The CLI size difference is **208,018 bytes** of PostgreSQL and logging aliases in A/B and **839,477 bytes** in C–E, which also includes a **631,459-byte** alias into Sharp’s JavaScript package. The Sharp native binding and libvips each have one physical copy. At the conservative ceiling, full server has **5,382,080 bytes** of headroom using the CLI count. Hosted layer bytes were unavailable.

### API bytes by component

| Component                         |          A |          B |          C |           D |           E | E percentage |
| --------------------------------- | ---------: | ---------: | ---------: | ----------: | ----------: | -----------: |
| Payload core                      |    500,327 |    501,020 |    501,168 |     501,168 |     501,168 |       0.206% |
| Payload UI and related            |    131,769 |    142,151 |    142,192 |     142,192 |     142,192 |       0.058% |
| Next.js                           |  5,355,854 |  5,355,800 |  5,355,788 |   5,355,788 |   5,355,788 |       2.197% |
| React and React DOM               |     19,468 |     19,468 |     19,468 |      19,468 |      19,468 |       0.008% |
| Database adapter and dependencies |    431,354 |    431,350 |    431,345 |     431,345 |     431,345 |       0.177% |
| Plugin runtime                    |          0 |    210,510 |    280,725 |     280,725 |     280,725 |       0.115% |
| Sanity                            |          0 |     88,903 |     88,919 |      88,919 |      88,919 |       0.036% |
| Mediabunny                        |          0 |          0 |          0 |           0 |           0 |       0.000% |
| Sharp                             |  1,047,627 |  1,047,627 |  1,047,627 |   1,047,627 |   1,047,627 |       0.430% |
| libvips                           | 18,711,101 | 18,711,101 | 18,711,101 |  18,711,101 |  18,711,101 |       7.675% |
| FFmpeg executable                 |          0 |          0 |          0 |     510,168 |     510,168 |       0.209% |
| ffprobe executable                |          0 |          0 |          0 |     219,280 |     219,280 |       0.090% |
| FFmpeg shared libraries           |          0 |          0 |          0 | 214,008,304 | 214,008,304 |      87.788% |
| Other application dependencies    |  2,075,853 |  2,268,748 |  2,268,739 |   2,268,739 |   2,268,739 |       0.931% |
| Generated application code        |    152,947 |    157,112 |    158,282 |     158,475 |     158,451 |       0.065% |
| Assets and miscellaneous          |         21 |         21 |         21 |      35,168 |      35,168 |       0.014% |
| Total                             | 28,426,321 | 28,933,811 | 29,005,375 | 243,778,467 | 243,778,443 |         100% |

Browser mode adds **507,490 bytes** as a whole. Its trace attributes **210,510 bytes** to plugin code, **88,903 bytes** to Sanity, and about **193 KB** of added other application dependencies. Mediabunny was installed with the plugin and absent from the REST function in all arms.

Sharp plus libvips accounts for **19,758,728 bytes** in every arm. Next.js declares Sharp as optional and traces it for its own server runtime even in this plain Payload fixture. Selecting server images adds **0 bytes** of Sharp or libvips here, plus **71,564 bytes** in the API function relative to browser mode because `/server` introduces its processing code. Browser mode does not need the plugin’s optional Sharp peer. The shared `/server` entrypoint traces both native JavaScript adapters even when only one is selected. Engine initialization follows the selected mode. D and E differ by 24 bytes of generated configuration.

The FFmpeg kit adds **214,772,899 bytes**, or **88.1%** of full server. It accounted for about **90.1%** of the previous readiness fixture’s **238,273,862 bytes**. Full server is **5,504,581 bytes** larger than that earlier artifact. The REST graph and resolved Sharp version differed between the two runs, so that difference is not a controlled measurement.

Only the API function contained Sharp, libvips, or server processing code in this fixture. Only the API function in D/E contained FFmpeg. The other unique function contained roughly 2.10 MB of Next.js and page runtime files. Separating a processing route could move 214.77 MB off the ordinary REST function. Even a function with no other dependencies would still need 214.77 MB, so the upper bound on savings for the largest function here is about 29.01 MB. A separate route still needs Payload configuration, access checks, database access, and processing state. Any duplicated runtime would increase the total footprint.

### Native kit and comparison

BtbN `linux64-gpl-shared`, FFmpeg and ffprobe **n8.1.4-20261203**, from the [December 3 build](https://github.com/BtbN/FFmpeg-Builds/releases/tag/autobuild-2026-12-03-12-48). The archive was **53,441,120 bytes** and matched the release’s SHA-256 `a1a4bb0732feeb8c844e0e0be4c161c74c669befab7e9d764abf028ca807eec1`. The plugin does not ship these binaries. This build reports GPLv3-or-later with `libx264`. Keep the notices and review the obligations of distributing the exact build.

| Staged file              |       Bytes |
| ------------------------ | ----------: |
| `lib/libavcodec.so.62`   | 122,596,272 |
| `lib/libavfilter.so.11`  |  39,276,864 |
| `lib/libavformat.so.62`  |  23,690,656 |
| `lib/libswscale.so.9`    |  13,668,296 |
| `lib/libavutil.so.60`    |   8,617,640 |
| `lib/libavdevice.so.62`  |   5,655,848 |
| `bin/ffmpeg`             |     510,168 |
| `lib/libswresample.so.6` |     502,728 |
| `bin/ffprobe`            |     219,280 |
| `LICENSE.txt`            |      35,147 |
| Total                    | 214,772,899 |

Both ELF executables directly require all seven shared libraries, including `libavdevice`. Their loader path is `$ORIGIN/../lib`. In an Amazon Linux 2023 Node.js 26 x64 container, `ldd` resolved the seven libraries from the artifact and other system libraries from the container. Every staged ELF file was stripped. Executables retained mode 0755. There was one copy per SONAME. No ffplay, build headers, static libraries, or binaries for other architectures entered the function.

- **Shared BtbN, duplicate names.** Adding the seven versioned files as regular copies alongside the SONAME files produced **457,786,747 bytes**. The Vercel analyzer reported **437.38 MiB** and rejected the build. SONAME-only staging saved **214,008,304 bytes** without altering the executables or library contents.
- **BtbN static GPL, same release.** The two executables measured **350,911,456 bytes** before adding the application. This exceeds the standard limit.
- **BtbN shared LGPL, same release.** The smaller build advertises OpenH264 and lacks `libx264`. It does not satisfy the existing adapter’s required encoder check.
- **Jellyfin 8.1.3-2.** The verified [portable Linux x64 archive](https://github.com/jellyfin/jellyfin-ffmpeg/releases/tag/v8.1.3-2) contains matching binaries with `fd` support. Its executables total **219,615,920 bytes**, about 4.84 MB more than the BtbN kit including notices. The Bookworm shared package declares glibc **2.35** or newer and additional OS libraries. The clean runtime tested here has glibc **2.34**.
- **Pruned production trace.** A repeat of E excluded four exact TypeScript declaration files under Sharp and Payload’s nested `get-tsconfig`, plus the package-local test directories of `sonic-boom` and `thread-stream`. It removed 62 files totaling **331,475 bytes**, with **448 bytes** of generated-route metadata added, for a net API reduction of **331,027 bytes**. The result was **243,447,416 bytes** and passed the local production processing checks. The CLI estimate was **232.80 MiB**. These exclusions depend on the measured dependency tree.

Outside duplicated FFmpeg staging, the two identical regular-file pairs over 1 KiB were the Next.js OG and Satori license texts (**16,725 bytes** each), and the two module-specific `get-tsconfig` declaration files (**29,404 bytes** each). License texts remain at both package paths. The trace contained no source maps or plugin examples, fixtures, or documentation. Traced test fixtures belonged to transitive logging packages. Framework OG fonts and WebAssembly, runtime CJS/ESM package files, and native loaders were retained. No custom FFmpeg build was tested. The shared build and route-scoped staging fit this application without adding a binary distribution to maintain.

### Production execution and limits

All five emitted API functions ran through the Vercel launcher in a clean, read-only Amazon Linux 2023 container (Node.js **26.13.1**, glibc **2.34**, [AWS runtime image](https://docs.aws.amazon.com/lambda/latest/dg/nodejs-image.html)). They authenticated and read from independent disposable PostgreSQL databases. The container mounted the emitted function tree. In C, E, and the pruned variant, the emitted Sharp adapter resized a synthetic PNG to **48 × 32**, cropped a **30 × 22** region, and preserved RGBA samples. D, E, and the pruned variant passed independent ffprobe inspection of remux, crop, poster, and audio-removal outputs. H.264 and AAC packet hashes confirmed compatible stream copying, and decode checks confirmed crop geometry and content.

The pruned artifact also processed the maintainer’s **11,257,700-byte** MP4. Optional optimization kept the original. The crop produced a **1440 × 1080** H.264 MP4 and a **1280 × 960** JPEG. Independent probe and decode verified the **7.340667 s** duration and BT.709 video metadata. The operation omitted linked timecode as designed and the original checksum was unchanged. These measurements do not establish Vercel cold-start performance, upload latency, or hosted execution.

Use the standard deployment path when the actual consumer trace fits with headroom. Vercel announced [Large Functions](https://vercel.com/changelog/vercel-functions-can-now-be-up-to-5-gb-in-package-size) on June 29, 2026. Its [current function limits](https://vercel.com/docs/functions/limitations#large-functions), checked December 7, 2026, describe a **5 GB uncompressed public beta** for Node.js, Bun, and Python on Fluid Compute with Active CPU. Eligible new projects have support enabled by default; existing projects can set `VERCEL_SUPPORT_LARGE_FUNCTIONS=1` and redeploy. Secure Compute and Static IPs are now supported; BYOC is not. The documented eligibility rules do not state a separate Pro or Enterprise requirement. Functions under the standard limit still use the standard path. This investigation measured no hosted cold-start or operational impact of the beta.

Function package size is independent of request-body size. Vercel announced a separate [20 MiB inbound request-body beta](https://vercel.com/changelog/vercel-functions-now-support-request-bodies-up-to-20mib) on November 20, 2026, requiring Fluid Compute, an eligible runtime, Performance (4 GB) memory on Pro or Enterprise, and `VERCEL_SUPPORT_LARGE_REQUEST_BODY=1`. The opt-in removes access to the request body in Routing Middleware; the Edge runtime retains its default limit. The default request-body limit is 4.5 MB. No request-body beta or hosted deployment was tested in this investigation. The recorded fixture sizes were not re-measured for the 0.6.0 release.

### Largest full-server files and dependency groups

| File                                                                          |       Bytes |
| ----------------------------------------------------------------------------- | ----------: |
| `native-bin/lib/libavcodec.so.62`                                             | 122,596,272 |
| `native-bin/lib/libavfilter.so.11`                                            |  39,276,864 |
| `native-bin/lib/libavformat.so.62`                                            |  23,690,656 |
| `node_modules/@img/sharp-libvips-linux-x64/lib/libvips-cpp.so.8.18.7`         |  18,699,288 |
| `native-bin/lib/libswscale.so.9`                                              |  13,668,296 |
| `native-bin/lib/libavutil.so.60`                                              |   8,617,640 |
| `native-bin/lib/libavdevice.so.62`                                            |   5,655,848 |
| `.next/server/chunks/[root-of-the-server]__0s1qyqdy49s9v._.js`                |   2,170,892 |
| `node_modules/next/dist/compiled/@vercel/og/resvg.wasm`                       |   1,378,357 |
| `node_modules/next/dist/compiled/@vercel/og/index.node.js`                    |     837,279 |
| `node_modules/next/dist/compiled/@vercel/og/index.edge.js`                    |     738,910 |
| `node_modules/next/dist/compiled/next-server/app-page-turbo.runtime.prod.js`  |     707,231 |
| `native-bin/bin/ffmpeg`                                                       |     510,168 |
| `native-bin/lib/libswresample.so.6`                                           |     502,728 |
| `node_modules/@img/sharp-linux-x64/lib/sharp-linux-x64-0.35.5.node`           |     415,112 |
| `node_modules/next/dist/compiled/next-server/server.runtime.prod.js`          |     222,826 |
| `native-bin/bin/ffprobe`                                                      |     219,280 |
| `.next/server/chunks/ssr/node_modules_next_dist_00k-8bkydp5c6._.js`           |     219,099 |
| `node_modules/next/dist/compiled/next-server/app-route-turbo.runtime.prod.js` |     187,112 |
| `.next/server/chunks/node_modules_05p-ruvteum_z._.js`                         |     163,540 |
| `node_modules/next/dist/compiled/fast-jwt/index.js`                           |     131,737 |
| `node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf`                |     125,956 |
| `node_modules/sharp/dist/index.d.cts`                                         |      92,885 |
| `node_modules/sharp/dist/index.d.mts`                                         |      87,987 |
| `node_modules/@payloadcms/next/dist/routes/rest/og/roboto-regular.woff`       |      80,304 |
| `node_modules/next/dist/compiled/@vercel/og/yoga.wasm`                        |      71,736 |
| `node_modules/sharp/dist/output.cjs`                                          |      65,469 |
| `node_modules/sharp/dist/output.mjs`                                          |      65,452 |
| `.next/server/chunks/ssr/node_modules_next_dist_0vn8q0im74u1u._.js`           |      47,600 |
| `node_modules/next/dist/compiled/ws/index.js`                                 |      45,840 |

| Dependency group              |       Bytes |
| ----------------------------- | ----------: |
| FFmpeg shared libraries       | 214,008,304 |
| @img/sharp-libvips-linux-x64  |  18,711,101 |
| next                          |   5,355,788 |
| sharp                         |     631,459 |
| undici                        |     519,323 |
| FFmpeg executable             |     510,168 |
| payload                       |     501,168 |
| @img/sharp-linux-x64          |     416,168 |
| date-fns                      |     306,828 |
| @klnap/payload-storage-sanity |     280,725 |
| ffprobe executable            |     219,280 |
| @payloadcms/drizzle           |     159,529 |
| rxjs                          |     158,110 |
| (generated and metadata)      |     129,589 |
| get-tsconfig                  |     115,635 |
| ajv                           |     101,459 |
| @sanity/client                |      88,919 |
| pg                            |      86,580 |
| semver                        |      86,338 |
| sonic-boom                    |      84,872 |

## Historical image quality 100 experiment

Local measurements used Bun 1.4.5, Sharp 0.35.5 and libvips 8.18.7. Each row is one adapter run, including temporary-file I/O and processing, with output independently decoded by FFmpeg. Peak RSS includes the Bun process and native allocations. Times exclude FFmpeg verification and network transfer.

| JPEG fixture                                              |       Source | Quality |                   Result | Duration | Peak RSS |
| --------------------------------------------------------- | -----------: | ------: | -----------------------: | -------: | -------: |
| Detailed beach photo with ICC                             |  5911 × 3941 |      80 |   2560 × 1707, 392,048 B |   685 ms |  123 MiB |
| Same photo                                                |  5911 × 3941 |     100 | 3840 × 2560, 4,494,760 B |   784 ms |  150 MiB |
| Same photo resampled to test 48 MP input                  |  8064 × 6048 |     100 | 3840 × 2880, 4,701,694 B |  1416 ms |  176 MiB |
| Progressive JPEG with EXIF rotation, cropped then resized | 10000 × 6000 |     100 | 2302 × 3840, 4,116,569 B |  1937 ms |  440 MiB |

The stored 3840-pixel JPEG can exceed the source byte size despite the resize. The 48 MP and 60 MP sources are resolution stress fixtures derived from the available photograph. These single-run results do not establish browser memory use, an upper bound for all inputs, or hosted runtime capacity.

## Resize-first native measurements

On the same local toolchain, the reported 5911 × 3941 JPEG went from 1,739,775 B to 795,030 B at 3840 × 2560 in one 197 ms adapter run. A JPEG fixture resampled to 8064 × 6048 with ICC went from 6,645,715 B to 831,827 B at 3840 × 2880 in 1077 ms. The two outputs used the default Sharp encoder settings and decoded independently with FFmpeg.

A generated landscape H.264/AAC test clip went from 3840 × 2160 and 7,607,665 B to 1920 × 1080 and 469,056 B. Both files report 30 fps and one second of duration. The AAC packet hashes match. A generated 1080p60 clip with about 13 Mb/s of video kept its original bytes. These measurements describe the fixtures and do not predict production media sizes or browser performance.
