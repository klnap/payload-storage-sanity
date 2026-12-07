import { expect, test } from 'bun:test'
import { decodedFrameMatches } from './videoFrame'

test('accepts a decoded frame only when both seek and presented media time match the request', () => {
  expect(decodedFrameMatches(3.25, 3.24, 3.26)).toBe(true)
  expect(decodedFrameMatches(3.25, 2.1, 2.1)).toBe(false)
  expect(decodedFrameMatches(3.25, 3.25, 0)).toBe(false)
})
