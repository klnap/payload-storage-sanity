import { describe, expect, test } from 'bun:test'
import { resolveSanityVideoUrl } from './videoUrl'

describe('resolveSanityVideoUrl', () => {
  test('accepts an HTTPS Sanity file URL', () => {
    const url = 'https://cdn.sanity.io/files/demo/production/clip.mp4'
    expect(resolveSanityVideoUrl(url)).toBe(url)
  })

  test('accepts a file URL on the configured CDN', () => {
    const url = 'https://media.example.com/files/demo/production/clip.mp4'
    expect(resolveSanityVideoUrl(url, 'https://media.example.com')).toBe(url)
  })

  test('rejects malformed, non-HTTP, non-file, and untrusted URLs without throwing', () => {
    expect(resolveSanityVideoUrl('cdn.sanity.io/files/demo/production/clip.mp4')).toBeUndefined()
    expect(
      resolveSanityVideoUrl('https://cdn.sanity.io:invalid/files/demo/clip.mp4')
    ).toBeUndefined()
    expect(resolveSanityVideoUrl('http://cdn.sanity.io/files/demo/production/clip.mp4')).toBe(
      'http://cdn.sanity.io/files/demo/production/clip.mp4'
    )
    expect(
      resolveSanityVideoUrl('https://cdn.sanity.io/images/demo/production/poster.jpg')
    ).toBeUndefined()
    expect(
      resolveSanityVideoUrl('https://untrusted.example/files/demo/production/clip.mp4')
    ).toBeUndefined()
  })
})
