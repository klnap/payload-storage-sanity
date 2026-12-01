import { describe, expect, test } from 'bun:test'
import {
  VIDEO_COMPRESSION_MAX_BYTES,
  videoCompressionBitrate,
  videoCompressionDimensions,
} from './videoCompression'

describe('video compression budget', () => {
  test('fits landscape and portrait frames without enlarging smaller frames', () => {
    expect(videoCompressionDimensions(3840, 2160)).toEqual({ width: 1920, height: 1080 })
    expect(videoCompressionDimensions(2160, 3840)).toEqual({ width: 1080, height: 1920 })
    expect(videoCompressionDimensions(640, 360)).toEqual({ width: 640, height: 360 })
  })

  test('leaves room for audio and container overhead', () => {
    const dimensions = { width: 1920, height: 1080 }
    const audio = 192_000
    const duration = 180
    const bitrate = videoCompressionBitrate(
      dimensions,
      VIDEO_COMPRESSION_MAX_BYTES,
      duration,
      audio
    )
    expect(bitrate).toBeGreaterThan(0)
    expect(((bitrate + audio) * duration) / 8).toBeLessThan(VIDEO_COMPRESSION_MAX_BYTES)
  })
})
