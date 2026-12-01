import { describe, expect, test } from 'bun:test'
import { resolveVideoOptimization } from '@/core/config/videoOptimization'
import {
  configuredVideoOptimization,
  hasMp4FastStart,
  videoPresetDimensions,
} from './videoOptimization'

function boxes(...types: string[]) {
  return Uint8Array.from(
    types.flatMap((type) => [0, 0, 0, 8, ...Array.from(type, (char) => char.charCodeAt(0))])
  )
}

describe('video optimization', () => {
  test('uses the developer selection without any editor input', () => {
    expect(configuredVideoOptimization(resolveVideoOptimization())).toBeUndefined()
    expect(configuredVideoOptimization(resolveVideoOptimization(false))).toBeUndefined()
    expect(
      configuredVideoOptimization(resolveVideoOptimization({ defaultPreset: 'web' }))
    ).toMatchObject({ preset: { id: 'web', maxResolution: 1080 }, removeAudio: false })
  })

  test('fits 4K portrait and landscape in the Web preset without upscaling', () => {
    expect(videoPresetDimensions(3840, 2160, 1080)).toEqual({ width: 1920, height: 1080 })
    expect(videoPresetDimensions(2160, 3840, 1080)).toEqual({ width: 1080, height: 1920 })
    expect(videoPresetDimensions(640, 360, 1080)).toEqual({ width: 640, height: 360 })
    expect(videoPresetDimensions(4000, 1000, 1080)).toEqual({ width: 1920, height: 480 })
  })

  test('recognizes classic Fast Start but leaves fragmented or inconclusive MP4 for remux', () => {
    const fastStart = [0, 0, 0, 24, 109, 111, 111, 118, ...boxes('mvhd', 'trak')]
    const fragmented = [0, 0, 0, 32, 109, 111, 111, 118, ...boxes('mvhd', 'trak', 'mvex')]
    expect(
      hasMp4FastStart(Uint8Array.from([...boxes('ftyp'), ...fastStart, ...boxes('free', 'mdat')]))
    ).toBe(true)
    expect(hasMp4FastStart(Uint8Array.from([...boxes('ftyp', 'mdat'), ...fastStart]))).toBe(false)
    expect(
      hasMp4FastStart(Uint8Array.from([...boxes('ftyp'), ...fragmented, ...boxes('moof', 'mdat')]))
    ).toBe(false)
    expect(hasMp4FastStart(boxes('ftyp', 'moov'))).toBe(false)
  })
})
