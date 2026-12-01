import { describe, expect, test } from 'bun:test'
import { resolveAssetOptimization } from '@/core/config/assetOptimization'
import { inspectMp4 } from './videoMp4'
import {
  createFrameRateLimiter,
  planVideoProcessing,
  videoOutputDimensions,
} from './videoOptimization'

const policy = resolveAssetOptimization(undefined).video
if (!policy) throw new Error('Expected enabled optimization')

const source = {
  policy,
  dimensions: { width: 2560, height: 1440 },
  videoCompatible: true,
  audioCompatible: true,
  hasAudio: true,
  fastStart: true,
  crop: false,
  averageFps: 60,
  peakFps: 60,
  sourceBitrate: 5_000_000,
}

describe('video preparation policy', () => {
  test('uses the cheapest operation while enforcing the policy', () => {
    expect(planVideoProcessing(source).mode).toBe('original')
    expect(planVideoProcessing({ ...source, fastStart: false }).mode).toBe('remux')
    expect(planVideoProcessing({ ...source, audioCompatible: false }).mode).toBe('remux')
    expect(planVideoProcessing({ ...source, policy: { ...policy, removeAudio: true } }).mode).toBe(
      'remux'
    )
    expect(planVideoProcessing({ ...source, crop: true, videoCompatible: false }).mode).toBe(
      'transcode'
    )
    expect(planVideoProcessing({ ...source, sourceBitrate: 12_000_000 }).rejectGrowth).toBe(true)
  })

  test('fits landscape, portrait, square and ultrawide bounds without upscaling', () => {
    for (const [width, height, expectedWidth, expectedHeight] of [
      [3840, 2160, 2560, 1440],
      [2160, 3840, 1440, 2560],
      [2000, 2000, 1440, 1440],
      [640, 360, 640, 360],
      [4000, 1000, 2560, 640],
      [641, 361, 640, 360],
    ]) {
      expect(videoOutputDimensions({ width, height }, policy)).toEqual({
        width: expectedWidth,
        height: expectedHeight,
      })
    }
  })

  test('targets bitrate at the output resolution and FPS without raising the source rate', () => {
    const input = { ...source, sourceBitrate: 25_000_000 }
    expect(planVideoProcessing(input).bitrate).toBe(10_000_000)
    expect(planVideoProcessing({ ...input, averageFps: 30, peakFps: 30 }).bitrate).toBe(6_000_000)
    expect(
      planVideoProcessing({ ...input, dimensions: { width: 1280, height: 720 } }).bitrate
    ).toBe(2_500_000)
    expect(planVideoProcessing({ ...input, policy: { ...policy, maxFrameRate: 30 } }).bitrate).toBe(
      6_000_000
    )
    expect(
      planVideoProcessing({
        ...input,
        policy: { ...policy, bitrate: 3_000_000 },
        dimensions: { width: 1280, height: 720 },
      }).bitrate
    ).toBe(3_000_000)
    expect(planVideoProcessing({ ...source, videoCompatible: false }).bitrate).toBe(
      source.sourceBitrate
    )
  })

  test('preserves rates under the cap, including fractional and variable rates', () => {
    for (const fps of [24, 25, 30, 50, 60, 60_000 / 1001]) {
      expect(planVideoProcessing({ ...source, averageFps: fps, peakFps: fps }).cap).toBeUndefined()
    }
    expect(planVideoProcessing({ ...source, averageFps: 25, peakFps: 120 }).cap).toBe(60)
    const limit = createFrameRateLimiter(30, 60_000)
    const timestamps = [0, 1001 / 60000, 2002 / 60000, 0.125, 0.15, 0.25]
    expect(timestamps.filter(limit)).toEqual([0, 2002 / 60000, 0.125, 0.25])
  })
})

function box(type: string, ...contents: Blob[]) {
  const size = 8 + contents.reduce((sum, part) => sum + part.size, 0)
  const header = new DataView(new ArrayBuffer(8))
  header.setUint32(0, size)
  Array.from(type, (char, index) => header.setUint8(index + 4, char.charCodeAt(0)))
  return new Blob([header.buffer, ...contents])
}

test('distinguishes classic Fast Start from late or fragmented metadata', async () => {
  const movie = box(
    'moov',
    box('mvhd'),
    box('trak'),
    box('trak'),
    box('free', new Blob(['x'.repeat(300_000)]))
  )
  expect(await inspectMp4(new Blob([box('ftyp'), movie, box('mdat')]))).toEqual({
    fastStart: true,
    tracks: 2,
  })
  expect(await inspectMp4(new Blob([box('mdat'), movie]))).toEqual({ fastStart: false, tracks: 2 })
  expect(await inspectMp4(box('moov', box('mvhd'), box('trak'), box('mvex')))).toEqual({
    fastStart: false,
    tracks: 1,
  })
  expect(await inspectMp4(box('moov'))).toBeUndefined()
})
