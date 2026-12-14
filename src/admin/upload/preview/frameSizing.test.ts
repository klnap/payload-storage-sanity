import { expect, test } from 'bun:test'
import { previewFrameHeight } from './frameSizing'

test('quantizes, clamps and ignores small layout changes', () => {
  expect(previewFrameHeight(603)).toBe(600)
  expect(previewFrameHeight(100)).toBe(180)
  expect(previewFrameHeight(Number.NaN)).toBe(180)
  expect(previewFrameHeight(612, 600)).toBe(600)
  expect(previewFrameHeight(623, 600)).toBe(600)
  expect(previewFrameHeight(632, 600)).toBe(632)
  expect(previewFrameHeight(560, 600)).toBe(560)
})
