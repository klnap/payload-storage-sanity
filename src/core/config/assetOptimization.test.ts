import { expect, test } from 'bun:test'
import { resolveAssetOptimization } from './assetOptimization'

const resolveVideoOptimization = (options: unknown) => resolveAssetOptimization(options).video

const defaults = {
  maxLongEdge: 1920,
  maxShortEdge: 1080,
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
  expect(resolveVideoOptimization({ video: { maxLongEdge: 1080 } })).toEqual({
    ...defaults,
    maxLongEdge: 1080,
  })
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
    [{ video: { maxShortEdge: 0 } }, 'optimization.video.maxShortEdge'],
    [{ video: { removeAudio: 'false' } }, 'optimization.video.removeAudio'],
    [{ video: { bitrate: 0 } }, 'optimization.video.bitrate'],
    [{ video: { maxLongEdge: null } }, 'optimization.video.maxLongEdge'],
  ] as const) {
    expect(() => resolveVideoOptimization(value)).toThrow(field)
  }
})

test('resolves image and video settings independently', () => {
  expect(resolveAssetOptimization(undefined)).toEqual({
    image: { maxLongEdge: 3840 },
    video: defaults,
  })
  expect(resolveAssetOptimization({})).toEqual(resolveAssetOptimization(undefined))
  expect(resolveAssetOptimization(false)).toEqual({ image: false, video: false })
  expect(resolveAssetOptimization({ image: false })).toEqual({ image: false, video: defaults })
  expect(resolveAssetOptimization({ video: false, image: { maxLongEdge: 8192 } })).toEqual({
    image: { maxLongEdge: 8192 },
    video: false,
  })
  expect(() => resolveAssetOptimization({ image: { maxLongEdge: 0 } })).toThrow(
    'optimization.image.maxLongEdge'
  )
  expect(resolveAssetOptimization({ image: { quality: 92 } }).image).toEqual({
    maxLongEdge: 3840,
    quality: 92,
  })
  expect(resolveAssetOptimization({ image: { maxLongEdge: 1280, quality: 1 } }).image).toEqual({
    maxLongEdge: 1280,
    quality: 1,
  })
  for (const quality of [0, 0.8, 92.5, 101, Infinity, null, '92']) {
    expect(() => resolveAssetOptimization({ image: { quality } })).toThrow(
      'optimization.image.quality'
    )
  }
})
