import { expect, test } from 'bun:test'
import { resolveVideoOptimization } from './videoOptimization'

test('omitted and empty optimization settings use the 1440p preset', () => {
  const expected = resolveVideoOptimization({ video: { preset: '1440p' } })
  expect(resolveVideoOptimization(undefined)).toEqual(expected)
  expect(resolveVideoOptimization({})).toEqual(expected)
  expect(resolveVideoOptimization({ video: undefined })).toEqual(expected)
})

test('global false and video false disable automatic preparation', () => {
  expect(resolveVideoOptimization(false)).toBe(false)
  expect(resolveVideoOptimization({ video: false })).toBe(false)
})

test('resolves all three built-in presets and honors typed overrides in bits per second', () => {
  for (const [preset, width, height, at30, at60] of [
    ['720p', 1280, 720, 2_500_000, 4_000_000],
    ['1080p', 1920, 1080, 4_000_000, 6_000_000],
    ['1440p', 2560, 1440, 6_000_000, 10_000_000],
  ]) {
    expect(resolveVideoOptimization({ video: { preset } })).toEqual({
      maxLongEdge: width,
      maxShortEdge: height,
      maxFrameRate: 60,
      bitrate: { width, height, at30, at60 },
      removeAudio: false,
    })
  }
  expect(
    resolveVideoOptimization({
      video: {
        preset: '1440p',
        overrides: { maxFrameRate: 30, removeAudio: true, bitrate: 4_000_000 },
      },
    })
  ).toEqual({
    maxLongEdge: 2560,
    maxShortEdge: 1440,
    maxFrameRate: 30,
    bitrate: 4_000_000,
    removeAudio: true,
  })
})

const custom = {
  maxLongEdge: 3840,
  maxShortEdge: 2160,
  maxFrameRate: 60000 / 1001,
  bitrate: 10_000_000,
  removeAudio: false,
}

test('custom settings allow 4K and fractional FPS', () => {
  expect(resolveVideoOptimization({ video: { custom } })).toEqual(custom)
})

test('rejects invalid and ambiguous policies early', () => {
  for (const [value, field] of [
    [true, 'optimization'],
    [{ video: true }, 'optimization.video'],
    [{ video: {} }, 'optimization.video'],
    [{ video: { preset: '4K' } }, 'optimization.video.preset'],
    [{ video: { preset: '720p', custom } }, 'optimization.video'],
    [{ video: { custom, overrides: {} } }, 'optimization.video.overrides'],
    [
      { video: { custom: { ...custom, maxFrameRate: Infinity } } },
      'optimization.video.custom.maxFrameRate',
    ],
    [
      { video: { preset: '1080p', overrides: { maxShortEdge: 2560 } } },
      'optimization.video.overrides.maxShortEdge',
    ],
    [
      { video: { preset: '1080p', overrides: { removeAudio: 'false' } } },
      'optimization.video.overrides.removeAudio',
    ],
    [
      { video: { preset: '1080p', overrides: { bitrate: 0 } } },
      'optimization.video.overrides.bitrate',
    ],
    [
      { video: { preset: '1080p', overrides: { quality: 100 } } },
      'optimization.video.overrides.quality',
    ],
  ] as const) {
    expect(() => resolveVideoOptimization(value)).toThrow(field)
  }
})
