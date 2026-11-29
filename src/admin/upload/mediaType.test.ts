import { expect, test } from 'bun:test'
import { resolveUploadMediaType } from './mediaType'

test('selected upload type takes precedence over persisted media type', () => {
  expect(resolveUploadMediaType({ name: 'replacement.jpg', type: 'image/jpeg' }, 'video')).toBe(
    'image'
  )
  expect(resolveUploadMediaType({ name: 'replacement.mp4', type: 'video/mp4' }, 'image')).toBe(
    'video'
  )
})

test('uses persisted type when no replacement file is staged', () => {
  expect(resolveUploadMediaType(undefined, 'video')).toBe('video')
  expect(resolveUploadMediaType(undefined, null)).toBe('file')
})
