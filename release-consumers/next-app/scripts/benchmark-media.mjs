import { chromium } from 'playwright'

const base = process.env.PSS_BENCH_BASE_URL ?? 'http://127.0.0.1:4800'
const samples = Math.max(1, Number.parseInt(process.env.PSS_BENCH_SAMPLES ?? '5', 10))
const cacheModes = (process.env.PSS_BENCH_CACHE_MODES ?? 'cold,warm')
  .split(',')
  .map((mode) => mode.trim())
  .filter((mode) => mode === 'cold' || mode === 'warm')
const cpuThrottleRate = Math.max(1, Number(process.env.PSS_BENCH_CPU_RATE ?? '1'))
const networkProfile = process.env.PSS_BENCH_NETWORK_PROFILE ?? 'none'
const networkConditions = {
  none: { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 },
  fast3g: {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  },
}
const fixtureUrls = {
  image: process.env.PSS_BENCH_IMAGE_URL,
  video: process.env.PSS_BENCH_VIDEO_URL,
  poster: process.env.PSS_BENCH_POSTER_URL,
}
for (const [kind, value] of Object.entries(fixtureUrls)) {
  if (!value)
    throw new Error(`Set PSS_BENCH_${kind.toUpperCase()}_URL to a validated synthetic fixture.`)
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.hostname !== 'cdn.sanity.io') {
    throw new Error(`PSS_BENCH_${kind.toUpperCase()}_URL must be a public Sanity CDN URL.`)
  }
}
if (cacheModes.length === 0)
  throw new Error('PSS_BENCH_CACHE_MODES must include cold, warm, or both')
if (!networkConditions[networkProfile]) {
  throw new Error(`Unsupported PSS_BENCH_NETWORK_PROFILE: ${networkProfile}`)
}
const routes = [
  { name: 'native-image', path: '/native-image', profile: 'image', variant: 'native' },
  { name: 'sanity-image', path: '/sanity-image', profile: 'image', variant: 'sanity-image' },
  {
    name: 'image-only-dispatcher',
    path: '/image-only',
    profile: 'dispatcher-image',
    variant: 'dispatcher',
  },
  {
    name: 'native-player-fixed-poster',
    path: '/native-player',
    profile: 'fixed-poster',
    variant: 'native',
  },
  {
    name: 'sanity-player-fixed-poster',
    path: '/player-equivalent',
    profile: 'fixed-poster',
    variant: 'sanity-video',
  },
  {
    name: 'native-player-managed-poster',
    path: '/native-player-managed',
    profile: 'managed-poster',
    variant: 'native-application-implementation',
  },
  {
    name: 'sanity-player-managed-poster',
    path: '/player-only',
    profile: 'managed-poster',
    variant: 'sanity-video',
  },
  {
    name: 'native-background-fixed-poster',
    path: '/native-background',
    profile: 'fixed-poster-background',
    variant: 'native',
  },
  {
    name: 'sanity-background-fixed-poster',
    path: '/background-equivalent',
    profile: 'fixed-poster-background',
    variant: 'sanity-video',
  },
  {
    name: 'native-background-managed-poster',
    path: '/native-background-managed',
    profile: 'managed-poster-background',
    variant: 'native-application-implementation',
  },
  {
    name: 'sanity-background-managed-poster',
    path: '/background-only',
    profile: 'managed-poster-background',
    variant: 'sanity-video',
  },
  { name: 'sanity-media-dispatcher', path: '/media', profile: 'dispatcher', variant: 'dispatcher' },
]
const profiles = [
  ['desktop', 1280, 800, 1],
  ['mobile', 390, 844, 3],
]
const browser = await chromium.launch({ headless: true })
const browserVersion = browser.version()
const runs = []
try {
  // Validate and decode every fixture before collecting any performance samples. A successful
  // response alone is insufficient: this also checks image dimensions and real video playback.
  const fixturePage = await browser.newPage()
  const fixtureResponses = new Map()
  fixturePage.on('response', (response) => {
    const url = new URL(response.url())
    if (url.hostname !== 'cdn.sanity.io') return
    fixtureResponses.set(url.pathname, {
      status: response.status(),
      contentType: response.headers()['content-type'] ?? '',
    })
  })
  const fixedPoster = new URL(fixtureUrls.poster)
  fixedPoster.searchParams.set('auto', 'format')
  fixedPoster.searchParams.set('w', '640')
  fixedPoster.searchParams.set('q', '80')
  const decodedFixtures = await fixturePage.evaluate(
    async ({ image, poster, fixedPoster, video }) => {
      const withTimeout = (promise, label) => {
        let timer
        return Promise.race([
          promise,
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error(`${label} did not complete within 10 seconds`)),
              10000
            )
          }),
        ]).finally(() => clearTimeout(timer))
      }
      const loadImage = async (src) => {
        const element = new Image()
        element.src = src
        await withTimeout(element.decode(), 'image decode')
        return { width: element.naturalWidth, height: element.naturalHeight }
      }
      const [imageDimensions, posterDimensions, fixedPosterDimensions] = await Promise.all([
        loadImage(image),
        loadImage(poster),
        loadImage(fixedPoster),
      ])
      const element = document.createElement('video')
      element.muted = true
      element.playsInline = true
      element.preload = 'metadata'
      element.src = video
      await withTimeout(
        new Promise((resolve, reject) => {
          element.addEventListener('loadedmetadata', resolve, { once: true })
          element.addEventListener(
            'error',
            () => reject(new Error('video metadata could not be decoded')),
            { once: true }
          )
        }),
        'video metadata'
      )
      await withTimeout(element.play(), 'video playback')
      const presentedFrame = await withTimeout(
        new Promise((resolve) => {
          element.requestVideoFrameCallback((_, metadata) => {
            resolve({ presentedFrames: metadata.presentedFrames, mediaTime: metadata.mediaTime })
          })
        }),
        'video frame presentation'
      )
      const videoMetadata = {
        width: element.videoWidth,
        height: element.videoHeight,
        duration: element.duration,
        presentedFrame,
      }
      element.pause()
      return { imageDimensions, posterDimensions, fixedPosterDimensions, videoMetadata }
    },
    {
      image: fixtureUrls.image,
      poster: fixtureUrls.poster,
      fixedPoster: fixedPoster.toString(),
      video: fixtureUrls.video,
    }
  )
  await fixturePage.close()
  const expectedFixtures = [
    [fixtureUrls.image, 'image/'],
    [fixtureUrls.poster, 'image/'],
    [fixedPoster.toString(), 'image/'],
    [fixtureUrls.video, 'video/'],
  ]
  for (const [fixture, expectedType] of expectedFixtures) {
    const response = fixtureResponses.get(new URL(fixture).pathname)
    if (!response || response.status < 200 || response.status >= 300) {
      throw new Error(
        `Fixture request failed before benchmarking: ${fixture} (${response?.status ?? 'no response'}).`
      )
    }
    if (!response.contentType.toLowerCase().startsWith(expectedType)) {
      throw new Error(`Fixture has unexpected content type ${response.contentType}: ${fixture}`)
    }
  }
  for (const [kind, dimensions] of [
    ['image', decodedFixtures.imageDimensions],
    ['poster', decodedFixtures.posterDimensions],
    ['fixed poster', decodedFixtures.fixedPosterDimensions],
    ['video', decodedFixtures.videoMetadata],
  ]) {
    if (!(dimensions.width > 0 && dimensions.height > 0)) {
      throw new Error(`${kind} fixture has invalid decoded dimensions.`)
    }
    if (dimensions.width !== 640 || dimensions.height !== 480) {
      throw new Error(
        `${kind} fixture must decode as 640x480 to match the benchmark asset metadata; got ${dimensions.width}x${dimensions.height}.`
      )
    }
  }
  if (
    !(decodedFixtures.videoMetadata.duration > 0) ||
    !(decodedFixtures.videoMetadata.presentedFrame.presentedFrames > 0)
  ) {
    throw new Error('Video fixture did not play or has no valid duration.')
  }
  process.stdout.write(`[benchmark] Validated media fixtures: ${JSON.stringify(decodedFixtures)}\n`)

  for (const [profile, width, height, dpr] of profiles) {
    for (const cacheMode of cacheModes) {
      for (let iteration = 1; iteration <= samples; iteration++) {
        for (const route of routes) {
          const { name, path, profile: comparisonProfile, variant } = route
          const context = await browser.newContext({
            viewport: { width, height },
            deviceScaleFactor: dpr,
          })
          const page = await context.newPage()
          const cdp = await context.newCDPSession(page)
          await cdp.send('Network.enable')
          await cdp.send('Network.setCacheDisabled', { cacheDisabled: cacheMode === 'cold' })
          await cdp.send('Network.emulateNetworkConditions', networkConditions[networkProfile])
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottleRate })
          await page.addInitScript(() => {
            window.__pssLcp = null
            window.__pssCls = 0
            window.__pssFirstVideoFrame = null
            try {
              new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                  window.__pssLcp = entry.startTime
                }
              }).observe({ type: 'largest-contentful-paint', buffered: true })
              new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                  if (!entry.hadRecentInput) window.__pssCls += entry.value
                }
              }).observe({ type: 'layout-shift', buffered: true })
              new PerformanceObserver((list) => {
                window.__pssLongTasks = (window.__pssLongTasks ?? []).concat(
                  list.getEntries().map(({ startTime, duration }) => ({ startTime, duration }))
                )
              }).observe({ type: 'longtask', buffered: true })
            } catch {}
            const watchVideo = (video) => {
              if (!(video instanceof HTMLVideoElement) || video.__pssWatchingFrame) return
              video.__pssWatchingFrame = true
              video.requestVideoFrameCallback?.((now, metadata) => {
                window.__pssFirstVideoFrame = {
                  now,
                  mediaTime: metadata.mediaTime,
                  presentedFrames: metadata.presentedFrames,
                }
              })
            }
            new MutationObserver((records) => {
              for (const record of records) {
                for (const node of record.addedNodes) {
                  if (node instanceof HTMLVideoElement) watchVideo(node)
                  if (node instanceof Element) node.querySelectorAll('video').forEach(watchVideo)
                }
              }
            }).observe(document, { childList: true, subtree: true })
          })
          const errors = []
          const mediaResponses = []
          const networkResponses = new Map()
          const networkTransfers = []
          cdp.on('Network.responseReceived', ({ requestId, response, type }) => {
            networkResponses.set(requestId, {
              url: response.url,
              mimeType: response.mimeType,
              status: response.status,
              resourceType: type,
              fromDiskCache: response.fromDiskCache,
              fromServiceWorker: response.fromServiceWorker,
            })
          })
          cdp.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
            const response = networkResponses.get(requestId)
            if (!response) return
            networkTransfers.push({ ...response, encodedDataLength })
            networkResponses.delete(requestId)
          })
          cdp.on('Network.loadingFailed', ({ requestId, errorText, canceled }) => {
            const response = networkResponses.get(requestId)
            if (!response) return
            networkTransfers.push({ ...response, errorText, canceled, encodedDataLength: null })
            networkResponses.delete(requestId)
          })
          page.on('pageerror', (error) => errors.push(error.message))
          page.on('console', (message) => {
            if (message.type() === 'error') errors.push(message.text())
          })
          page.on('response', async (response) => {
            if (new URL(response.url()).hostname !== 'cdn.sanity.io') return
            const headers = response.headers()
            mediaResponses.push({
              status: response.status(),
              type: headers['content-type'] ?? null,
              contentLength: Number(headers['content-length'] ?? 0),
              resource: response.request().resourceType(),
              urlPath: new URL(response.url()).pathname,
            })
          })
          const url = `${base}${path}`
          if (cacheMode === 'warm') {
            await page.goto(url, { waitUntil: 'load' })
            errors.length = 0
            mediaResponses.length = 0
            networkTransfers.length = 0
            networkResponses.clear()
          }
          const startedAt = performance.now()
          await page.goto(url, { waitUntil: 'load' })
          await page.waitForTimeout(600)
          const metrics = await page.evaluate(() => {
            const entries = performance.getEntriesByType('resource')
            const nav = performance.getEntriesByType('navigation')[0]
            const scripts = entries.filter(
              (entry) => entry.name.includes('/_next/static/') && entry.name.endsWith('.js')
            )
            const styles = entries.filter(
              (entry) => entry.name.includes('/_next/static/') && entry.name.endsWith('.css')
            )
            const image = [...document.images].find(
              (item) => new URL(item.currentSrc).hostname === 'cdn.sanity.io'
            )
            const video = document.querySelector('video')
            return {
              fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
              domContentLoaded: nav?.domContentLoadedEventEnd ?? null,
              load: nav?.loadEventEnd ?? null,
              lcp: window.__pssLcp,
              cls: window.__pssCls,
              jsTransferBytes: scripts.reduce((sum, entry) => sum + entry.transferSize, 0),
              jsEncodedBytes: scripts.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
              initialJsTransferBytes: scripts
                .filter((entry) => entry.startTime <= (nav?.domContentLoadedEventEnd ?? Infinity))
                .reduce((sum, entry) => sum + entry.transferSize, 0),
              deferredJsTransferBytes: scripts
                .filter((entry) => entry.startTime > (nav?.domContentLoadedEventEnd ?? Infinity))
                .reduce((sum, entry) => sum + entry.transferSize, 0),
              cssTransferBytes: styles.reduce((sum, entry) => sum + entry.transferSize, 0),
              image: image
                ? {
                    currentSrc: image.currentSrc,
                    loading: image.loading,
                    fetchPriority: image.fetchPriority,
                    naturalWidth: image.naturalWidth,
                    naturalHeight: image.naturalHeight,
                    rect: image.getBoundingClientRect().toJSON(),
                  }
                : null,
              video: video
                ? {
                    paused: video.paused,
                    preload: video.preload,
                    readyState: video.readyState,
                    dimensions: [video.videoWidth, video.videoHeight],
                    rect: video.getBoundingClientRect().toJSON(),
                  }
                : null,
              longTasks: entries
                .filter((entry) => entry.entryType === 'longtask')
                .map((entry) => ({ startTime: entry.startTime, duration: entry.duration })),
              observedLongTasks: window.__pssLongTasks ?? [],
              firstVideoFrame: window.__pssFirstVideoFrame,
              retainedHeapBytes: performance.memory?.usedJSHeapSize ?? null,
              posterImageCount: [...document.images].filter((item) =>
                item.closest('[slot="poster"]')
              ).length,
            }
          })
          runs.push({
            profile,
            iteration,
            route: name,
            comparisonProfile,
            variant,
            cacheMode,
            cpuThrottleRate,
            networkProfile,
            viewport: { width, height, dpr },
            elapsedMs: Math.round(performance.now() - startedAt),
            metrics,
            mediaResponses,
            networkTransfers,
            transferSummary: {
              encodedResponseBytes: networkTransfers.reduce(
                (sum, response) => sum + (response.encodedDataLength ?? 0),
                0
              ),
              javascriptEncodedResponseBytes: networkTransfers
                .filter((response) => response.resourceType === 'Script')
                .reduce((sum, response) => sum + (response.encodedDataLength ?? 0), 0),
              sanityCdnEncodedResponseBytes: networkTransfers
                .filter((response) => new URL(response.url).hostname === 'cdn.sanity.io')
                .reduce((sum, response) => sum + (response.encodedDataLength ?? 0), 0),
              failedResponses: networkTransfers.filter((response) => response.errorText).length,
            },
            errors,
          })
          await context.close()
        }
      }
    }
  }
} finally {
  await browser.close()
}

process.stdout.write(
  `${JSON.stringify(
    {
      browser: browserVersion,
      base,
      samplesPerRouteAndProfile: samples,
      cacheModes,
      cpuThrottleRate,
      networkProfile,
      method:
        'Production Next.js routes; sequential interleaved route order; fresh context per route run. Cold mode disables browser cache; warm mode performs an unrecorded navigation then measures a second navigation in the same context. CPU and network throttling are set by PSS_BENCH_CPU_RATE and PSS_BENCH_NETWORK_PROFILE. CDN edge state is uncontrolled. Profile fixed-poster compares a shared 640px/quality-80 Sanity CDN poster URL and matching playback props. Profile managed-poster compares SanityVideo responsive poster behavior against a direct next-video implementation using next/image, the same Sanity loader, responsive sizes, quality, and focal positioning. These profiles separate wrapper parity from complete managed functionality. CDP Network.loadingFinished encodedDataLength is recorded per response as the browser-observed encoded response payload; it is not a full wire-byte counter and cache-served responses may report zero. Long tasks and first presented video frames are browser-observed where supported; hydration is not isolated by this runner.',
      runs,
    },
    null,
    2
  )}\n`
)
