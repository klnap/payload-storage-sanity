import { expect, test } from 'bun:test'
import { isPendingCropCurrent } from './pendingImageCrop'

test('pending crops are invalidated by a different source or document revision', () => {
  const file = new File(['x'], 'a.jpg')
  const pending = { source: file, updatedAt: '2026-01-01' }
  expect(isPendingCropCurrent(pending, file, '2026-01-01')).toBe(true)
  expect(isPendingCropCurrent(pending, new File(['x'], 'a.jpg'), '2026-01-01')).toBe(false)
  expect(isPendingCropCurrent(pending, file, '2026-01-02')).toBe(false)
  expect(isPendingCropCurrent({ source: 'image-a', updatedAt: 1 }, 'image-b', 1)).toBe(false)
})
