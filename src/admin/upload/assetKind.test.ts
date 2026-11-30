import { expect, test } from 'bun:test'
import { resolveUploadMediaType } from './assetKind'

test('selected upload type takes precedence over persisted media type', () => {
  expect(resolveUploadMediaType({ name: 'replacement.jpg', type: 'image/jpeg' }, 'video/mp4')).toBe(
    'image'
  )
  expect(resolveUploadMediaType({ name: 'replacement.mp4', type: 'video/mp4' }, 'image/jpeg')).toBe(
    'video'
  )
})

test('uses persisted type when no replacement file is staged', () => {
  expect(resolveUploadMediaType(undefined, 'video/mp4')).toBe('video')
  expect(resolveUploadMediaType(undefined, null)).toBe('file')
})
