import { expect, test } from 'bun:test'
import { createSanityClient } from '../client'
import { createSanityUsageReader } from './read'

test('uses the pinned management URL and existing token while project details can fail separately', async () => {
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
      if (url.pathname.includes('/projects/')) return Response.json({}, { status: 403 })
      return Response.json({
        resourceType: 'project',
        resourceId: 'demo',
        usage: { documents: 10 },
      })
    },
  })
  const snapshot = await createSanityUsageReader(client, 'demo')(new AbortController().signal)
  expect(snapshot.projectDetailsUnavailable).toBe(true)
  expect(snapshot.metrics.find(({ id }) => id === 'documents')?.used).toBe(10)
  const usageUrl = urls.find((url) => url.pathname.includes('/usage/'))
  expect(usageUrl?.origin).toBe('https://api.sanity.io')
  expect(usageUrl?.pathname).toBe('/v2026-09-01/usage/project/demo/snapshot')
  expect(usageUrl?.searchParams.get('period')).toBe('month')
  expect(
    urls.find((url) => url.pathname.endsWith('/projects/demo'))?.searchParams.get('includeMembers')
  ).toBe('false')
  expect(client.config().useProjectHostname).toBe(true)
})

test.each([
  [400, 'configuration'],
  [401, 'sanityForbidden'],
  [403, 'sanityForbidden'],
  [408, 'timeout'],
  [429, 'rateLimited'],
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
