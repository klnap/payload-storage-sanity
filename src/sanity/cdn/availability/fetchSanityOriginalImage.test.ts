import { expect, spyOn, test } from 'bun:test'
import { fetchSanityOriginalImage } from './fetchSanityOriginalImage'

test('requests the original image with authorization only on the canonical Sanity CDN', async () => {
  const request = spyOn(globalThis, 'fetch').mockResolvedValue(new Response())
  try {
    expect(() =>
      fetchSanityOriginalImage('https://custom.example/images/project/dev/image.webp', 'token', {})
    ).toThrow('no safe URL')
    expect(request).not.toHaveBeenCalled()

    await fetchSanityOriginalImage(
      'https://cdn.sanity.io/images/project/dev/image.webp?w=320',
      'token',
      { headers: { Range: 'bytes=0-31' } }
    )
    expect(String(request.mock.calls[0]?.[0])).toBe(
      'https://cdn.sanity.io/images/project/dev/image.webp?dlRaw='
    )
    expect(request.mock.calls[0]?.[1]?.redirect).toBe('error')
    const headers = new Headers(request.mock.calls[0]?.[1]?.headers)
    expect(headers.get('Authorization')).toBe('Bearer token')
    expect(headers.get('Range')).toBe('bytes=0-31')
  } finally {
    request.mockRestore()
  }
})
