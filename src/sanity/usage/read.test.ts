import { expect, test } from 'bun:test'
import { createSanityClient } from '../client'
import { createSanityUsageReader } from './read'

test('uses the pinned management URL and existing token, requesting only storage and bandwidth', async () => {
  const urls: URL[] = []
  const client = createSanityClient({
    projectId: 'demo',
    dataset: 'production',
    token: 'fixture',
    apiVersion: '2021-06-07',
    resolveFetch: () => async (input, init) => {
      const request = new Request(input, init)
      const url = new URL(request.url)
      urls.push(url)
      expect(request.headers.get('authorization')).toBe('Bearer fixture')
      expect(request.headers.has('x-sanity-project-id')).toBe(false)
      expect(request.redirect).toBe('manual')
      return Response.json({
        resourceType: 'project',
        resourceId: 'demo',
        usage: { assets: 10, bandwidth: 20 },
      })
    },
  })
  const snapshot = await createSanityUsageReader(client, 'demo')(new AbortController().signal)
  expect(snapshot.metrics[0]).toMatchObject({ id: 'assets', used: 10, unit: 'bytes', limit: null })
  expect(urls).toHaveLength(1)
  expect(urls[0]?.origin).toBe('https://api.sanity.io')
  expect(urls[0]?.pathname).toBe('/v2026-09-01/usage/project/demo/snapshot')
  expect(urls[0]?.searchParams.get('period')).toBe('month')
  expect(urls[0]?.searchParams.get('metrics')).toBe('assets,bandwidth')
  expect(client.config().useProjectHostname).toBe(true)
})

test.each([
  ['free', 'hard-limit'],
  ['growth', 'billable-overage'],
] as const)(
  'uses the published %s base quota and honors per-metric overrides',
  async (plan, behavior) => {
    const client = createSanityClient({
      projectId: 'demo',
      dataset: 'production',
      token: 'fixture',
      resolveFetch: () => async () =>
        Response.json({
          resourceType: 'project',
          resourceId: 'demo',
          usage: { assets: 10, bandwidth: 20 },
        }),
    })
    const read = createSanityUsageReader(client, 'demo', {
      plan,
      quotas: { assets: { bytes: 500_000_000_000 } },
    })
    const { metrics } = await read(new AbortController().signal)
    expect(metrics[0]).toMatchObject({ limit: 500_000_000_000 })
    expect(metrics[0]).not.toHaveProperty('quotaBehavior')
    expect(metrics[1]).toMatchObject({ limit: 100_000_000_000, quotaBehavior: behavior })
  }
)

test.each([
  [400, 'configuration'],
  [401, 'sanityForbidden'],
  [403, 'sanityForbidden'],
  [408, 'timeout'],
  [429, 'sanityRateLimited'],
  [500, 'unavailable'],
] as const)(
  'maps provider status %i to %s without forwarding the error body',
  async (status, code) => {
    const client = createSanityClient({
      projectId: 'demo',
      dataset: 'production',
      token: 'fixture',
      resolveFetch: () => async () =>
        Response.json(
          { message: 'provider detail' },
          {
            status,
            headers: status === 429 ? { 'Retry-After': '17' } : {},
          }
        ),
    })
    expect(
      await createSanityUsageReader(
        client,
        'demo'
      )(new AbortController().signal).catch((error: unknown) => error)
    ).toMatchObject({ code, message: code, ...(status === 429 && { retryAfter: 17 }) })
  }
)

test('reports a missing token before making any request', async () => {
  const client = createSanityClient({
    projectId: 'demo',
    dataset: 'production',
    resolveFetch: () => async () => {
      throw new Error('unexpected network request')
    },
  })
  await expect(
    createSanityUsageReader(client, 'demo')(new AbortController().signal)
  ).rejects.toMatchObject({ code: 'configuration' })
})
