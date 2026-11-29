import { expect, test } from 'bun:test'
import { resolvePosterPreviewUrl } from './posterPreview'

test('uses a confirmed local poster only while its source asset remains active', () => {
  const local = { assetId: 'file-current', url: 'blob:confirmed-poster' }
  expect(
    resolvePosterPreviewUrl('file-current', local, 'https://cdn.sanity.io/images/poster.jpg')
  ).toBe('blob:confirmed-poster')
  expect(
    resolvePosterPreviewUrl('file-replaced', local, 'https://cdn.sanity.io/images/poster.jpg')
  ).toBe('https://cdn.sanity.io/images/poster.jpg')
  expect(resolvePosterPreviewUrl('file-current', undefined, undefined)).toBeUndefined()
})
