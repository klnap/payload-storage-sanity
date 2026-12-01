import { expect, mock, test } from 'bun:test'
import type { PayloadRequest } from 'payload'
import type { SanityUsageSnapshot } from '@/core/sanityUsage'
import { SanityUsageReadError } from '@/sanity/usage/read'
import { createSanityUsageEndpoint } from './sanityUsageEndpoint'

const usage: SanityUsageSnapshot = {
  projectId: 'configured',
  periodStart: '2026-12-01',
  periodEnd: '2027-01-01',
  fetchedAt: '2026-12-01',
  metrics: [],
}

function req({
  user = 'reader',
  query = '',
  signal,
}: {
  user?: string | null
  query?: string
  signal?: AbortSignal
} = {}) {
  return Object.assign(
    new Request(`https://cms.test/custom-api/sanity-storage/usage${query}`, { signal }),
    {
      user: user ? { collection: 'accounts', id: user } : null,
      payload: { logger: { warn: mock() } },
    }
  ) as unknown as PayloadRequest
}

test('uses an authenticated request and explicit access before contacting Sanity', async () => {
  const access = mock(async ({ req }: { req: PayloadRequest }) => req.user?.id === 'reader')
  const read = mock(async () => usage)
  const { handler, path } = createSanityUsageEndpoint(access, read)
  expect(path).toBe('/sanity-storage/usage')
  expect((await handler(req({ user: null }))).status).toBe(401)
  expect(access).not.toHaveBeenCalled()
  expect((await handler(req({ user: 'editor', query: '?check=access' }))).status).toBe(403)
  const check = await handler(req({ query: '?check=access' }))
  expect(check.status).toBe(204)
  expect(check.headers.get('Cache-Control')).toBe('private, no-store')
  expect(read).not.toHaveBeenCalled()
  expect((await (await handler(req({ query: '?projectId=untrusted' }))).json()).projectId).toBe(
    'configured'
  )
  expect(read).toHaveBeenCalledTimes(1)
})

test('a policy error fails closed without leaking the failure', async () => {
  const read = mock(async () => usage)
  const { handler } = createSanityUsageEndpoint(() => {
    throw new Error('private details')
  }, read)
  const response = await handler(req())
  expect(response.status).toBe(403)
  expect(await response.json()).toEqual({ code: 'forbidden' })
  expect(read).not.toHaveBeenCalled()
})

test('coalesces reads, preserves other waiters and reuses a recent success for immediate refreshes', async () => {
  const { promise, resolve } = Promise.withResolvers<SanityUsageSnapshot>()
  const read = mock((_signal: AbortSignal) => promise)
  const { handler } = createSanityUsageEndpoint(() => true, read)
  const controller = new AbortController()
  const first = handler(req({ signal: controller.signal }))
  const second = handler(req())
  await Bun.sleep(0)
  expect(read).toHaveBeenCalledTimes(1)
  controller.abort()
  expect((await first).status).toBe(499)
  expect(read.mock.calls[0]?.[0].aborted).toBe(false)
  resolve(usage)
  expect((await second).status).toBe(200)
  const recent = await handler(req())
  expect(recent.status).toBe(200)
  expect(await recent.json()).toEqual(usage)
  expect((await handler(req({ user: null }))).status).toBe(401)
  expect(read).toHaveBeenCalledTimes(1)
})

test('aborts the upstream request when its last caller closes', async () => {
  const controller = new AbortController()
  const { promise, resolve } = Promise.withResolvers<AbortSignal>()
  const { handler } = createSanityUsageEndpoint(
    () => true,
    (signal) => {
      resolve(signal)
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      )
    }
  )
  const result = handler(req({ signal: controller.signal }))
  const upstream = await promise
  controller.abort()
  expect((await result).status).toBe(499)
  expect(upstream.aborted).toBe(true)
})

test('maps upstream errors and honors an upstream Retry-After', async () => {
  const read = mock(async () => {
    throw new SanityUsageReadError('sanityRateLimited', 13)
  })
  const { handler } = createSanityUsageEndpoint(() => true, read)
  const first = await handler(req())
  expect(first.status).toBe(429)
  expect(await first.json()).toEqual({ code: 'sanityRateLimited' })
  expect(first.headers.get('Retry-After')).toBe('13')
  expect((await handler(req())).headers.get('Retry-After')).toBe('13')
  expect(read).toHaveBeenCalledTimes(1)
})

test('identifies local throttling separately after a non-rate-limit error', async () => {
  const read = mock(async () => {
    throw new SanityUsageReadError('unavailable')
  })
  const { handler } = createSanityUsageEndpoint(() => true, read)
  expect((await handler(req())).status).toBe(502)
  const next = await handler(req())
  expect(next.status).toBe(429)
  expect(await next.json()).toEqual({ code: 'rateLimited' })
  expect(next.headers.get('Retry-After')).toBeTruthy()
  expect(read).toHaveBeenCalledTimes(1)
})
