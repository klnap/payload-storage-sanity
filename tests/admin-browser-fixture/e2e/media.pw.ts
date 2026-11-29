import { readFile, writeFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'
import { createPng } from '../src/sanityFixture'

const admin = { email: 'admin@fixture.test', password: 'fixture-admin-password-1' }
const playableVideo = await readFile(new URL('../assets/flower.mp4', import.meta.url))

type TileRect = {
  left: number
  right: number
  top: number
  bottom: number
  card: { left: number; right: number; width: number; styleWidth: string }
  row: { left: number; right: number; width: number }
}
type SidebarGeometry = {
  rows: number[]
  results: { left: number; right: number }
  tiles: TileRect[]
}

async function signIn(page: Page) {
  await page.goto('/admin/login')
  await page.locator('#field-email').fill(admin.email)
  await page.locator('#field-password').fill(admin.password)
  await page.getByRole('button', { name: /login/i }).click()
  await page.waitForURL((url) => !url.pathname.endsWith('/login'))
}

async function openMedia(page: Page) {
  await page.goto('/admin/collections/media')
  await expect(page.getByRole('heading', { name: /media/i }).first()).toBeVisible()
  await expect(page.getByRole('list', { name: 'Media results' })).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  // Sanity CDN bytes are synthetic in this fixture. The Payload app still uses the
  // package's mock Sanity API for uploads and metadata persistence.
  await page.route('https://cdn.sanity.io/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.includes('/files/')) {
      const range = route.request().headers().range
      const match = /^bytes=(\d+)-(\d*)$/.exec(range ?? '')
      if (match) {
        const start = Number(match[1])
        const end = Math.min(Number(match[2] || playableVideo.length - 1), playableVideo.length - 1)
        await route.fulfill({
          status: 206,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Accept-Ranges': 'bytes',
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${playableVideo.length}`,
          },
          contentType: 'video/mp4',
          body: playableVideo.subarray(start, end + 1),
        })
        return
      }
      await route.fulfill({
        status: 200,
        headers: { 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' },
        contentType: 'video/mp4',
        body: playableVideo,
      })
      return
    }
    const dimensions = /-(\d+)x(\d+)\.png$/.exec(url.pathname)
    const width = Number(dimensions?.[1] ?? 320)
    const height = Number(dimensions?.[2] ?? 240)
    const seed = [...url.pathname].reduce((value, character) => value + character.charCodeAt(0), 0)
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: createPng(width, height, seed),
    })
  })
})

test('gallery layouts stay measurable through sidebar animation', async ({ page }, testInfo) => {
  await signIn(page)
  await openMedia(page)

  const results = page.getByRole('list', { name: 'Media results' })
  const tiles = results.getByRole('link', { name: /^Edit / })
  await expect(tiles).toHaveCount(15)
  await expect(results.getByRole('img', { name: 'image media' })).toHaveCount(12)
  await page.mouse.move(0, 0)
  await expect(results.getByRole('img', { name: 'video media' })).toBeVisible()
  await expect(results.getByRole('img', { name: 'audio media' })).toBeVisible()
  await expect(results.getByRole('img', { name: 'file media' })).toBeVisible()

  const bounds = await tiles.evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect()
      return {
        x: rect.x,
        y: rect.y,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      }
    })
  )
  expect(bounds.every((box) => box.width > 0 && box.height > 0)).toBe(true)
  for (let index = 0; index < bounds.length; index += 1) {
    for (let other = index + 1; other < bounds.length; other += 1) {
      const a = bounds[index]!
      const b = bounds[other]!
      const overlaps = a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y
      expect(overlaps, `tiles ${index} and ${other} overlap`).toBe(false)
    }
  }

  const layout = page.getByRole('group', { name: 'Media layout' })
  await layout.getByRole('button', { name: 'Grid' }).click()
  await expect
    .poll(() => tiles.first().evaluate((node) => getComputedStyle(node.closest('li')!).aspectRatio))
    .toMatch(/4\s*\/\s*3/)
  await layout.getByRole('button', { name: 'Justified' }).click()
  await expect(tiles.first()).toBeVisible()
  await layout.getByRole('button', { name: 'List' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(15)
  await layout.getByRole('button', { name: 'Justified' }).click()
  await expect(tiles).toHaveCount(15)
  await page.screenshot({ path: testInfo.outputPath('media-gallery.png'), fullPage: true })

  await page.setViewportSize({ width: 1024, height: 900 })
  await page.evaluate(async () => {
    const transitions = document
      .getAnimations({ subtree: true })
      .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
    await Promise.all(transitions.map((animation) => animation.finished.catch(() => undefined)))
  })
  const menu = page.locator('.template-default__nav-toggler')
  await expect(menu).toBeVisible()
  const previousLabel = (await menu.getAttribute('aria-label'))?.toLowerCase()
  const cdp = await page.context().newCDPSession(page)
  const paintedFrames: Array<{ data: string; timestamp: number; geometry: SidebarGeometry }> = []
  let captureChain = Promise.resolve()
  cdp.on('Page.screencastFrame', (frame) => {
    void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId })
    captureChain = captureChain.then(async () => {
      const geometry = await page.evaluate(() => {
        const results = document.querySelector('[aria-label="Media results"]')
        if (!results) return undefined
        const resultsRect = results.getBoundingClientRect()
        const rows = Array.from(results.children).flatMap((row) => {
          const list = row.querySelector(':scope > ul')
          return list ? [Array.from(list.children).length] : []
        })
        const tiles = Array.from(results.querySelectorAll('a[aria-label^="Edit "]')).map((tile) => {
          const rect = tile.getBoundingClientRect()
          const card = tile.parentElement!
          const cardRect = card.getBoundingClientRect()
          const row = card.parentElement!
          const rowRect = row.getBoundingClientRect()
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            card: {
              left: cardRect.left,
              right: cardRect.right,
              width: cardRect.width,
              styleWidth: (card as HTMLElement).style.width,
            },
            row: { left: rowRect.left, right: rowRect.right, width: rowRect.width },
          }
        })
        return {
          rows,
          results: { left: resultsRect.left, right: resultsRect.right },
          tiles,
        }
      })
      if (geometry) {
        paintedFrames.push({
          data: frame.data,
          timestamp: frame.metadata.timestamp ?? 0,
          geometry,
        })
      }
    })
  })
  await cdp.send('Page.startScreencast', {
    everyNthFrame: 2,
    format: 'png',
    maxHeight: 900,
    maxWidth: 1280,
  })
  await menu.click()
  await expect(menu).toHaveAttribute(
    'aria-label',
    previousLabel === 'open menu' ? 'Close Menu' : 'Open Menu'
  )
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => {
      let stableFrames = 0
      const check = () => {
        const transitions = document
          .getAnimations({ subtree: true })
          .filter(
            (animation) =>
              animation.playState === 'running' &&
              animation.effect?.getComputedTiming().endTime !== Infinity
          )
        stableFrames = transitions.length ? 0 : stableFrames + 1
        if (stableFrames >= 2) resolve()
        else requestAnimationFrame(check)
      }
      requestAnimationFrame(check)
    })
  })
  await cdp.send('Page.stopScreencast')
  await captureChain
  await cdp.detach()

  expect(paintedFrames.length).toBeGreaterThan(2)
  const paintedFrameLinks = await Promise.all(
    paintedFrames.map(async (frame, index) => {
      const name = `sidebar-frame-${String(index).padStart(3, '0')}.png`
      await writeFile(testInfo.outputPath(name), Buffer.from(frame.data, 'base64'))
      return `<figure><img src="${name}" alt="Sidebar transition frame ${index + 1}"><figcaption>${frame.timestamp.toFixed(3)}s</figcaption></figure>`
    })
  )
  await writeFile(
    testInfo.outputPath('sidebar-filmstrip.html'),
    `<!doctype html><meta charset="utf-8"><title>Sidebar transition filmstrip</title><style>body{font:14px sans-serif;margin:16px}main{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}figure{margin:0}img{display:block;width:100%;height:auto}figcaption{padding:4px}</style><main>${paintedFrameLinks.join('')}</main>`
  )
  const frames = paintedFrames.map(({ geometry }) => geometry)
  const rowCounts = frames.map(({ rows }) => rows.length)
  let previousDirection = 0
  let directionChanges = 0
  for (let index = 1; index < rowCounts.length; index += 1) {
    const direction = Math.sign(rowCounts[index]! - rowCounts[index - 1]!)
    if (direction && previousDirection && direction !== previousDirection) directionChanges += 1
    if (direction) previousDirection = direction
  }
  expect(
    directionChanges,
    'row composition should not oscillate during one sidebar transition'
  ).toBe(0)

  const visibleFrames = frames.filter((frame) => frame.results.right > frame.results.left)
  expect(visibleFrames.length).toBeGreaterThan(0)
  let largestStep = 0
  for (let frameIndex = 0; frameIndex < visibleFrames.length; frameIndex += 1) {
    const frame = visibleFrames[frameIndex]!
    expect(frame.tiles, `painted frame ${frameIndex} should keep all tiles mounted`).toHaveLength(
      15
    )
    for (let index = 0; index < frame.tiles.length; index += 1) {
      const tile = frame.tiles[index]!
      expect(tile.left).toBeGreaterThanOrEqual(frame.results.left - 1)
      expect(
        tile.right,
        `painted frame ${frameIndex}, tile ${index}: ${JSON.stringify({ tile, results: frame.results, rows: frame.rows })}`
      ).toBeLessThanOrEqual(frame.results.right + 1)
      for (let other = index + 1; other < frame.tiles.length; other += 1) {
        const next = frame.tiles[other]!
        const overlaps =
          tile.left < next.right &&
          tile.right > next.left &&
          tile.top < next.bottom &&
          tile.bottom > next.top
        expect(overlaps, `painted frame ${frameIndex}: tiles ${index} and ${other} overlap`).toBe(
          false
        )
      }
      if (frameIndex > 0) {
        const previousFrame = visibleFrames[frameIndex - 1]!
        const prior = previousFrame.tiles[index]!
        // A new row partition is a genuine responsive redistribution; reject
        // large painted-frame jumps while the partition itself stays stable.
        const sameRows = previousFrame.rows.join(',') === frame.rows.join(',')
        if (sameRows) {
          largestStep = Math.max(
            largestStep,
            Math.abs(tile.left - prior.left),
            Math.abs(tile.top - prior.top),
            Math.abs(tile.right - prior.right),
            Math.abs(tile.bottom - prior.bottom)
          )
        }
      }
    }
  }
  expect(largestStep, 'tiles should not make a large painted-frame jump').toBeLessThan(500)
})

test('video hover preview plays briefly and stops when leaving its tile', async ({ page }) => {
  await signIn(page)
  await openMedia(page)

  await page.evaluate(() => {
    Reflect.set(window, '__galleryPreviewPlayed', false)
    document.addEventListener(
      'playing',
      (event) => {
        if (
          event.target instanceof HTMLVideoElement &&
          event.target.closest('[aria-label="Media results"]')
        ) {
          Reflect.set(window, '__galleryPreviewPlayed', true)
        }
      },
      true
    )
  })
  const videoTile = page.getByRole('link', { name: /^Edit fixture-video\.mp4/ })
  await videoTile.hover()
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, '__galleryPreviewPlayed')))
    .toBe(true)
  await page.mouse.move(0, 0)
  await expect(videoTile.locator('video')).toHaveCount(0)
})

test('reduced motion disables video hover previews', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await signIn(page)
  await openMedia(page)

  const videoTile = page.getByRole('link', { name: /^Edit fixture-video\.mp4/ })
  await videoTile.hover()
  await page.waitForTimeout(500)
  await expect(videoTile.locator('video')).toHaveCount(0)
})

test('media detail keeps its preview inside the main content bounds', async ({
  page,
}, testInfo) => {
  await signIn(page)
  await openMedia(page)
  await page.getByRole('link', { name: 'Edit 1', exact: true }).click()
  await expect(page.getByRole('heading', { name: '1', exact: true })).toBeVisible()

  const image = page.locator('main img').first()
  await expect(image).toBeVisible()
  const geometry = await image.evaluate((node) => {
    const rect = node.getBoundingClientRect()
    const main = node.closest('main')?.getBoundingClientRect()
    return main
      ? { left: rect.left, right: rect.right, mainLeft: main.left, mainRight: main.right }
      : null
  })
  expect(geometry).not.toBeNull()
  expect(geometry!.left).toBeGreaterThan(geometry!.mainLeft)
  expect(geometry!.right).toBeLessThan(geometry!.mainRight)
  await page.screenshot({ path: testInfo.outputPath('media-detail.png'), fullPage: true })
})

test('audio and file details show filenames and type artwork', async ({ page }) => {
  await signIn(page)
  await openMedia(page)

  for (const { filename, linkName } of [
    { filename: 'fixture-audio.mp3', linkName: /^Edit fixture-audio\.mp3/ },
    { filename: 'fixture-guide.pdf', linkName: /^Edit fixture-guide\.pdf/ },
  ]) {
    await page
      .getByRole('list', { name: 'Media results' })
      .getByRole('link', { name: linkName })
      .click()
    await expect(page.getByRole('heading').first()).toBeVisible()
    await expect(page.locator('main').getByText(filename, { exact: true })).toBeVisible()
    await expect(page.locator('main svg[aria-hidden="true"]').first()).toBeVisible()
    await page.goto('/admin/collections/media')
    await expect(page.getByRole('list', { name: 'Media results' })).toBeVisible()
  }
})

test('poster selection defers upload until save and retries a failed save', async ({ page }) => {
  const posterRequests: string[] = []
  let failFirstPosterWrite = true
  await page.route('**/api/media/*/poster', async (route) => {
    if (route.request().method() === 'POST' && failFirstPosterWrite) {
      failFirstPosterWrite = false
      await route.fulfill({ status: 500, body: 'fixture poster failure' })
      return
    }
    await route.continue()
  })
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/poster')) posterRequests.push(request.url())
  })

  await signIn(page)
  await openMedia(page)
  await page.getByRole('link', { name: /^Edit fixture-video\.mp4/ }).click()
  await expect(page.locator('main video').first()).toBeVisible()

  const openSelector = page.getByRole('button', { name: 'Choose video poster frame' })
  const openAndSeek = async (seconds: number) => {
    await openSelector.click()
    const selector = page.getByRole('region', { name: 'Choose video poster frame' })
    const slider = selector.getByRole('slider', { name: 'Frame time' })
    await expect(slider).toBeEnabled()
    const useFrame = selector.getByRole('button', { name: 'Use this frame' })
    await expect(useFrame).toBeEnabled()
    await slider.press(seconds < 1 ? 'ArrowRight' : 'End')
    await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(0)
    await expect(useFrame).toBeEnabled()
    const selectedTime = Number(await slider.inputValue())
    expect(selectedTime).toBeGreaterThan(0)
    expect(selectedTime).toBeLessThanOrEqual(5)
    await expect(selector.getByText(`Frame time: ${selectedTime.toFixed(2)} seconds`)).toBeVisible()
    return { selector, selectedTime }
  }

  const { selector: cancelledSelector } = await openAndSeek(0.05)
  await expect.poll(() => posterRequests.length).toBe(0)
  await cancelledSelector.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('region', { name: 'Choose video poster frame' })).toHaveCount(0)
  await expect(page.getByText(/Poster frame selected at/)).toHaveCount(0)
  expect(posterRequests).toHaveLength(0)

  const { selector: selectedSelector, selectedTime } = await openAndSeek(2.5)
  await selectedSelector.getByRole('button', { name: 'Use this frame' }).click()
  await expect(
    page.getByText(`Poster frame selected at ${selectedTime.toFixed(2)}s.`)
  ).toBeVisible()
  const savePoster = page.getByRole('button', { name: 'Save poster' })
  await expect(savePoster).toBeVisible()
  expect(posterRequests).toHaveLength(0)

  const failedPosterResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith('/poster') && response.request().method() === 'POST'
  )
  await savePoster.click()
  const failedResponse = await failedPosterResponse
  expect(failedResponse.status()).toBe(500)
  await expect(page.locator('span[role="alert"]')).toHaveText('Poster save failed (500).')
  await expect(savePoster).toBeVisible()
  await expect(
    page.getByText(`Poster frame selected at ${selectedTime.toFixed(2)}s.`)
  ).toBeVisible()
  expect(posterRequests).toHaveLength(1)

  const posterResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith('/poster') && response.request().method() === 'POST'
  )
  await savePoster.click()
  const response = await posterResponse
  const responseBody = await response.text()
  expect(response.ok(), `poster endpoint returned ${response.status()}: ${responseBody}`).toBe(true)
  const requestHeaders = await response.request().allHeaders()
  expect(Number(requestHeaders['x-sanity-poster-timestamp'])).toBeLessThanOrEqual(5)
  expect(posterRequests).toHaveLength(2)
  await expect(page.getByRole('button', { name: 'Save poster' })).toHaveCount(0)
})
