import { expect, test } from 'bun:test'
import {
  decodedFrameMatches,
  frameCaptureMatches,
  frameReadyForSource,
  isCurrentVideoEvent,
} from './videoFrame'

test('accepts a decoded frame only when both seek and presented media time match the request', () => {
  expect(decodedFrameMatches(3.25, 3.24, 3.26)).toBe(true)
  expect(decodedFrameMatches(3.25, 2.1, 2.1)).toBe(false)
  expect(decodedFrameMatches(3.25, 3.25, 0)).toBe(false)
})

test('discards frame export results after the selected source or seek generation changes', () => {
  expect(frameCaptureMatches(3, 3, 'blob:video-a', 'blob:video-a')).toBe(true)
  expect(frameCaptureMatches(3, 4, 'blob:video-a', 'blob:video-a')).toBe(false)
  expect(frameCaptureMatches(3, 3, 'blob:video-a', 'blob:video-b')).toBe(false)
})

test('frame readiness is valid only for the currently rendered source', () => {
  expect(frameReadyForSource('blob:video-a', 'blob:video-a')).toBe(true)
  expect(frameReadyForSource('blob:video-a', 'blob:video-b')).toBe(false)
  expect(frameReadyForSource(undefined, 'blob:video-a')).toBe(false)
})

test('rejects a delayed metadata event from the previous video element', () => {
  const previousVideo = {}
  const currentVideo = {}
  expect(isCurrentVideoEvent(currentVideo, currentVideo, 'blob:new', 'blob:new')).toBe(true)
  expect(isCurrentVideoEvent(previousVideo, currentVideo, 'blob:new', 'blob:new')).toBe(false)
  expect(isCurrentVideoEvent(currentVideo, currentVideo, 'blob:old', 'blob:new')).toBe(false)
})
