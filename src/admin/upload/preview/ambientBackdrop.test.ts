import { describe, expect, test } from 'bun:test'
import { presentMedia } from '../../gallery/asset'
import { ambientBackdropImage, hasLetterbox, resolveAmbientBackdrop } from './ambientBackdrop'

const LQIP = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
const CDN = 'https://cdn.sanity.io/images/p/d/abc-800x600.jpg?w=1920&h=1200&fit=max'

describe('resolveAmbientBackdrop', () => {
  test('prefers the LQIP, then a 64px CDN image, then the cached image', () => {
    expect(resolveAmbientBackdrop({ kind: 'image', lqip: LQIP, image: CDN, hasAlpha: false })).toBe(
      LQIP
    )
    const small = new URL(
      resolveAmbientBackdrop({ kind: 'image', image: CDN, hasAlpha: false }) ?? ''
    )
    expect(small.searchParams.get('w')).toBe('64')
    expect(small.searchParams.has('h')).toBe(false)
    expect(
      resolveAmbientBackdrop({ kind: 'image', image: 'blob:http://a/1', mime: 'image/jpeg' })
    ).toBe('blob:http://a/1')
    expect(
      resolveAmbientBackdrop({ kind: 'image', image: '/api/m/file.jpg', hasAlpha: false })
    ).toBe('/api/m/file.jpg')
  })

  test('videos use only their poster and never the video source', () => {
    expect(
      resolveAmbientBackdrop({ kind: 'video', poster: CDN, image: 'https://x.test/v.mp4' })
    ).toBe(CDN)
    expect(resolveAmbientBackdrop({ kind: 'video', image: CDN, lqip: LQIP })).toBeUndefined()
  })

  test('keeps transparent or unknown alpha images neutral', () => {
    expect(resolveAmbientBackdrop({ kind: 'image', lqip: LQIP, hasAlpha: true })).toBeUndefined()
    expect(resolveAmbientBackdrop({ kind: 'image', lqip: LQIP, mime: 'image/png' })).toBeUndefined()
    expect(resolveAmbientBackdrop({ kind: 'image', lqip: LQIP })).toBeUndefined()
    expect(resolveAmbientBackdrop({ kind: 'image', lqip: LQIP, mime: 'image/jpeg' })).toBe(LQIP)
    expect(
      resolveAmbientBackdrop({ kind: 'image', lqip: LQIP, mime: 'image/png', hasAlpha: false })
    ).toBe(LQIP)
  })

  test('rejects unsafe or missing sources', () => {
    for (const bad of [
      'javascript:alert(1)',
      '//evil.test/a.jpg',
      'https://user:pw@x.test/a.jpg',
      'data:text/html;base64,AAAA',
      'https://x.test/a"b.jpg\\',
      '',
    ]) {
      expect(resolveAmbientBackdrop({ kind: 'image', image: bad, hasAlpha: false })).toBeUndefined()
      expect(resolveAmbientBackdrop({ kind: 'video', poster: bad })).toBeUndefined()
    }
    expect(resolveAmbientBackdrop({ kind: 'image', hasAlpha: false })).toBeUndefined()
  })

  test('replacing the source changes the resolved value', () => {
    const a = resolveAmbientBackdrop({ kind: 'video', poster: `${CDN}&a=1` })
    const b = resolveAmbientBackdrop({ kind: 'video', poster: `${CDN}&a=2` })
    expect(a).not.toBe(b)
  })
})

describe('hasLetterbox', () => {
  test('is false when the media already fills the frame', () => {
    expect(hasLetterbox(4 / 3, 4 / 3)).toBe(false)
    expect(hasLetterbox(1.34, 4 / 3)).toBe(false)
  })
  test('is true for mismatched or unknown ratios', () => {
    expect(hasLetterbox(1, 4 / 3)).toBe(true)
    expect(hasLetterbox(3, 2)).toBe(true)
    expect(hasLetterbox(Number.NaN, 2)).toBe(true)
  })
})

describe('ambientBackdropImage', () => {
  test('escapes the source as a CSS string', () => {
    expect(ambientBackdropImage('https://x.test/a.jpg')).toBe('url("https://x.test/a.jpg")')
    expect(ambientBackdropImage('https://x.test/a"b.jpg')).toBe('url("https://x.test/a\\"b.jpg")')
  })
})

describe('presentMedia backdrop', () => {
  const sanity = (hasAlpha?: boolean) => ({
    asset: { metadata: { lqip: LQIP, ...(hasAlpha === undefined ? {} : { hasAlpha }) } },
  })
  test('is set for opaque images and omitted for alpha, SVG and files', () => {
    expect(
      presentMedia({ mimeType: 'image/jpeg', thumbnailURL: CDN, sanity: sanity(false) }).backdrop
    ).toBe(LQIP)
    expect(
      presentMedia({ mimeType: 'image/png', thumbnailURL: CDN, sanity: sanity(true) }).backdrop
    ).toBeUndefined()
    expect(
      presentMedia({ mimeType: 'image/svg+xml', thumbnailURL: CDN, sanity: sanity(false) }).backdrop
    ).toBeUndefined()
    expect(presentMedia({ mimeType: 'application/pdf' }).backdrop).toBeUndefined()
  })
})
