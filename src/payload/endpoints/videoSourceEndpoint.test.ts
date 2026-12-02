import { expect, mock, spyOn, test } from 'bun:test'
import { createVideoSourceEndpoint } from './videoSourceEndpoint'

const endpoint = createVideoSourceEndpoint({
  collection: 'media',
  projectId: 'example',
  dataset: 'development',
  cdnBaseUrl: 'https://media.example.test/assets',
})
const assetId = 'file-aabbcc-mp4'
const video = {
  id: 'video-1',
  mimeType: 'video/mp4',
  sanity: {
    asset: {
      _id: assetId,
      _type: 'sanity.fileAsset',
      path: 'files/example/development/aabbcc-clip_1080p.mp4',
    },
  },
}

test('serves the persisted MP4 range without forwarding browser origin or credentials', async () => {
  const findByID = mock(async () => video)
  const upstream = spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response('ftyp', {
      status: 206,
      headers: { 'Content-Type': 'video/mp4', 'Content-Range': 'bytes 4-7/64' },
    })
  )
  try {
    const response = await endpoint.handler({
      user: { id: 'editor' },
      routeParams: { id: video.id },
      searchParams: new URLSearchParams({ asset: assetId }),
      payload: { findByID },
      headers: new Headers({
        Range: 'bytes=4-7',
        Origin: 'http://localhost:4700',
        Cookie: 'test=value',
      }),
    } as never)
    expect(findByID).toHaveBeenCalledWith(expect.objectContaining({ overrideAccess: false }))
    expect(upstream).toHaveBeenCalledWith(
      'https://media.example.test/assets/files/example/development/aabbcc-clip_1080p.mp4',
      expect.objectContaining({ headers: { 'Accept-Encoding': 'identity', Range: 'bytes=4-7' } })
    )
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 4-7/64')
    expect(response.headers.get('accept-ranges')).toBe('bytes')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.text()).toBe('ftyp')
  } finally {
    upstream.mockRestore()
  }
})

test('does not serve an old asset identity or accept an anonymous request', async () => {
  const findByID = mock(async () => video)
  const req = {
    routeParams: { id: video.id },
    searchParams: new URLSearchParams({ asset: 'file-previous-mp4' }),
    payload: { findByID },
    headers: new Headers(),
  }
  expect((await endpoint.handler(req as never)).status).toBe(401)
  expect(findByID).not.toHaveBeenCalled()
  expect((await endpoint.handler({ ...req, user: { id: 'editor' } } as never)).status).toBe(404)
})
