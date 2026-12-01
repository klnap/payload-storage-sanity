import { expect, test } from 'bun:test'
import { resolveVideoOptimization } from './videoOptimization'

const defaults = {
  maxLongEdge: 2560,
  maxShortEdge: 1440,
  maxFrameRate: 60,
  removeAudio: false,
}

test('resolves default limits and leaves bitrate adaptive', () => {
  for (const value of [undefined, {}, { video: {} }]) {
    expect(resolveVideoOptimization(value)).toEqual(defaults)
  }
})

test('global false and video false disable automatic preparation', () => {
  expect(resolveVideoOptimization(false)).toBe(false)
  expect(resolveVideoOptimization({ video: false })).toBe(false)
})

test('partial overrides keep remaining defaults, including for high resolutions and fractional FPS', () => {
  const video = { maxLongEdge: 3840, maxFrameRate: 60000 / 1001, bitrate: 10_000_000 }
  expect(resolveVideoOptimization({ video })).toEqual({ ...defaults, ...video })
  expect(resolveVideoOptimization({ video: { removeAudio: true } })).toEqual({
    ...defaults,
    removeAudio: true,
  })
})

test('rejects invalid limits and retired options', () => {
  for (const [value, field] of [
    [true, 'optimization'],
    [{ video: true }, 'optimization.video'],
    [{ video: { preset: '720p' } }, 'optimization.video.preset'],
    [{ video: { custom: {} } }, 'optimization.video.custom'],
    [{ video: { overrides: {} } }, 'optimization.video.overrides'],
    [{ video: { enabled: true } }, 'optimization.video.enabled'],
    [{ video: { maxFrameRate: Infinity } }, 'optimization.video.maxFrameRate'],
    [{ video: { maxShortEdge: 2800 } }, 'optimization.video.maxShortEdge'],
    [{ video: { removeAudio: 'false' } }, 'optimization.video.removeAudio'],
    [{ video: { bitrate: 0 } }, 'optimization.video.bitrate'],
    [{ video: { maxLongEdge: null } }, 'optimization.video.maxLongEdge'],
  ] as const) {
    expect(() => resolveVideoOptimization(value)).toThrow(field)
  }
})
