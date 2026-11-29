import { expect, test, type Page } from '@playwright/test'

const admin = { email: 'admin@fixture.test', password: 'fixture-admin-password-1' }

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
    const pixel = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
      'base64'
    )
    await route.fulfill({ status: 200, contentType: 'image/png', body: pixel })
  })
})

test('gallery layouts expose all seeded media with non-overlapping measurable tiles', async ({
  page,
}) => {
  await signIn(page)
  await openMedia(page)

  const results = page.getByRole('list', { name: 'Media results' })
  const tiles = results.getByRole('link', { name: /^Edit / })
  await expect(tiles).toHaveCount(12)
  await expect(results.getByRole('img', { name: 'image media' })).toHaveCount(12)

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
    .toMatch(/1\.3333/)
  await layout.getByRole('button', { name: 'Justified' }).click()
  await expect(tiles.first()).toBeVisible()
  await layout.getByRole('button', { name: 'List' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(12)
})

test('media detail keeps its preview inside the main content bounds', async ({ page }) => {
  await signIn(page)
  await openMedia(page)
  await page.getByRole('link', { name: /Edit fixture-1\.png/i }).click()
  await expect(page.getByRole('heading', { name: /fixture-1\.png/i })).toBeVisible()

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
})
