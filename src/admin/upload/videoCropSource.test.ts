import { expect, test } from 'bun:test'
import { isAllowedVideoUrl } from './videoCropSource'

const origin = 'https://site.example'

test('remote video URLs need HTTPS or the same-origin video route, without credentials', () => {
  expect(isAllowedVideoUrl(new URL('https://cdn.example/a.mp4'), origin)).toBe(true)
  expect(isAllowedVideoUrl(new URL('http://cdn.example/a.mp4'), origin)).toBe(false)
  expect(isAllowedVideoUrl(new URL('https://user:secret@cdn.example/a.mp4'), origin)).toBe(false)
  expect(
    isAllowedVideoUrl(new URL('http://site.example/sanity-storage/video/source/a/b'), origin)
  ).toBe(false)
  expect(
    isAllowedVideoUrl(new URL('https://site.example/sanity-storage/video/source/a/b'), origin)
  ).toBe(true)
  expect(isAllowedVideoUrl(new URL('https://other.example/a.mp4'), origin)).toBe(true)
})
