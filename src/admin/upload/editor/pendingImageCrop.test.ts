import { expect, test } from 'bun:test'
import { imageApplyMode, isPendingCropCurrent } from './pendingImageCrop'

const cases = [
  // serverProcessing, localFile, nativePipelineCrop, expected
  [true, true, false, 'pending-crop'],
  [true, false, false, 'pending-crop'],
  [true, true, true, 'pending-crop'],
  [false, false, false, 'native-edits'],
  [false, true, true, 'native-edits'],
  [false, true, false, 'pending-crop'],
] as const

test.each(cases)(
  'Apply mode for server=%s local=%s native=%s is %s',
  (serverProcessing, localFile, nativePipelineCrop, mode) => {
    expect(imageApplyMode({ serverProcessing, localFile, nativePipelineCrop })).toBe(mode)
  }
)

test('pending crops are invalidated by a different source or document revision', () => {
  const file = new File(['x'], 'a.jpg')
  const pending = { source: file, updatedAt: '2026-01-01' }
  expect(isPendingCropCurrent(pending, file, '2026-01-01')).toBe(true)
  expect(isPendingCropCurrent(pending, new File(['x'], 'a.jpg'), '2026-01-01')).toBe(false)
  expect(isPendingCropCurrent(pending, file, '2026-01-02')).toBe(false)
  expect(isPendingCropCurrent({ source: 'image-a', updatedAt: 1 }, 'image-b', 1)).toBe(false)
})
