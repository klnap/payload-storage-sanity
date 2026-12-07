import { chromium } from 'playwright'

const base = process.env.PSS_BENCH_BASE_URL ?? 'http://127.0.0.1:4800'
const samples = Math.max(1, Number.parseInt(process.env.PSS_BENCH_SAMPLES ?? '5', 10))
const routes = [
  ['native-image', '/native-image'],
  ['sanity-image', '/image-only'],
  ['native-player', '/native-player'],
  ['sanity-player', '/player-only'],
  ['native-background', '/native-background'],
  ['sanity-background', '/background-only'],
]
const profiles = [
  ['desktop', 1280, 800, 1],
  ['mobile', 390, 844, 3],
]
const browser = await chromium.launch({ headless: true })
const browserVersion = browser.version()
const runs = []
try {
  for (const [profile, width, height, dpr] of profiles) {
    for (let iteration = 1; iteration <= samples; iteration++) {
      for (const [name, path] of routes) {
        const context = await browser.newContext({
          viewport: { width, height },
          deviceScaleFactor: dpr,
        })
        const page = await context.newPage()
        await page.addInitScript(() => {
          window.__pssLcp = null
          window.__pssCls = 0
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
          } catch {}
        })
        const errors = []
        const mediaResponses = []
        page.on('pageerror', (error) => errors.push(error.message))
        page.on('console', (message) => {
          if (message.type() === 'error') errors.push(message.text())
        })
        page.on('response', async (response) => {
          if (!response.url().includes('cdn.sanity.io/')) return
          const headers = response.headers()
          mediaResponses.push({
            status: response.status(),
            type: headers['content-type'] ?? null,
            contentLength: Number(headers['content-length'] ?? 0),
            resource: response.request().resourceType(),
            urlPath: new URL(response.url()).pathname,
          })
        })
        const startedAt = performance.now()
        await page.goto(`${base}${path}`, { waitUntil: 'load' })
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
          const image = [...document.images].find((item) =>
            item.currentSrc.includes('cdn.sanity.io')
          )
          const video = document.querySelector('video')
          return {
            domContentLoaded: nav?.domContentLoadedEventEnd ?? null,
            load: nav?.loadEventEnd ?? null,
            lcp: window.__pssLcp,
            cls: window.__pssCls,
            jsTransferBytes: scripts.reduce((sum, entry) => sum + entry.transferSize, 0),
            jsEncodedBytes: scripts.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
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
          }
        })
        runs.push({
          profile,
          iteration,
          route: name,
          viewport: { width, height, dpr },
          elapsedMs: Math.round(performance.now() - startedAt),
          metrics,
          mediaResponses,
          errors,
        })
        await context.close()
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
      method:
        'Production Next.js routes; sequential interleaved route order; fresh browser context per run; no CPU/network throttling; wait 600ms after load; CDN edge state is uncontrolled. Native and package video routes use preload=none; the native player also sets playsInline to match SanityVideo. Poster delivery is not fully matched: the native baseline uses a fixed 640px Sanity URL, while the package route uses a responsive managed SanityImage poster.',
      runs,
    },
    null,
    2
  )}\n`
)
