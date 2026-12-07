import { afterEach, expect, test } from 'bun:test'
import { SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import { nativePreparation } from './nativePreparation'

const realFetch = globalThis.fetch
const basePath = process.env.NEXT_BASE_PATH
afterEach(() => {
  globalThis.fetch = realFetch
  if (basePath === undefined) delete process.env.NEXT_BASE_PATH
  else process.env.NEXT_BASE_PATH = basePath
})

function capture(respond: () => Response = () => new Response(null, { status: 204 })) {
  const calls: { url: string; init?: RequestInit }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init })
    return respond()
  }) as typeof fetch
  return calls
}

const stored = { assetId: 'image-abc-1x1-jpg', filename: 'a.jpg', mimeType: 'image/jpeg', size: 10 }
const crop = { kind: 'crop', rect: { left: 0, top: 0, width: 1, height: 1 } } as const

test.each([
  ['/api', '/api/sanity-storage/processing'],
  ['/cms/api', '/cms/api/sanity-storage/processing'],
])('sends processing to a same-origin root-relative URL for apiRoute %s', async (apiRoute, url) => {
  const calls = capture()
  await nativePreparation({
    apiRoute,
    collection: 'media',
    documentId: 1,
    operation: crop,
    source: stored,
    signal: new AbortController().signal,
  })
  // A page on localhost and a configured serverURL on 127.0.0.1 must not matter: no origin is built.
  expect(calls[0]?.url).toBe(url)
  expect(calls[0]?.init).toMatchObject({ credentials: 'same-origin', redirect: 'error' })
})

test('honors the deployment base path through Payload URL formatting', async () => {
  process.env.NEXT_BASE_PATH = '/portal'
  const calls = capture()
  await nativePreparation({
    apiRoute: '/api',
    collection: 'media',
    documentId: 1,
    operation: crop,
    source: stored,
    signal: new AbortController().signal,
  })
  expect(calls[0]?.url).toBe('/portal/api/sanity-storage/processing')
})

test('cancels through the same same-origin endpoint', async () => {
  const controller = new AbortController()
  const calls = capture(() => {
    controller.abort()
    return new Response(null, { status: 204 })
  })
  await nativePreparation({
    apiRoute: '/api',
    collection: 'media',
    documentId: 1,
    operation: crop,
    source: stored,
    signal: controller.signal,
  }).catch(() => undefined)
  const cancel = calls.find(({ init }) => init?.method === 'DELETE')
  expect(cancel?.url).toMatch(new RegExp(`^/api${SANITY_STORAGE_PATHS.processing}/[0-9a-f-]{36}$`))
})

test('requests the external upload ticket same-origin and leaves the transport endpoint external', async () => {
  const calls = capture(() => new Response('{}', { status: 500 }))
  const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' })
  await nativePreparation({
    apiRoute: '/api',
    collection: 'media',
    operation: { kind: 'optimize' },
    source: file,
    transport: {
      endpoint: 'https://upload.example.test/upload',
      protocolVersion: 2,
      ticketPath: SANITY_STORAGE_PATHS.uploadTickets,
    },
    signal: new AbortController().signal,
  }).catch(() => undefined)
  expect(calls[0]?.url).toBe('/api/sanity-storage/upload/tickets')
  expect(calls.some(({ url }) => url.startsWith('http'))).toBe(false)
})
