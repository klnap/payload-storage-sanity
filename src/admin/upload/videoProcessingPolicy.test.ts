import { expect, test } from 'bun:test'
import type { DiscardedTrack } from 'mediabunny'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { inspectMp4 } from '@/core/processing/isoMedia'
import { inspectMatroskaTracks } from '@/core/processing/matroska'
import {
  assertConversionPreservesTracks,
  inspectTrackPreservation,
  originalVideoOnOptimizationFailure,
  videoOperation,
} from '@/core/processing/videoPolicy'

const box = (type: string, ...parts: Uint8Array<ArrayBuffer>[]) => {
  const bytes = new Uint8Array(8 + parts.reduce((sum, part) => sum + part.length, 0))
  new DataView(bytes.buffer).setUint32(0, bytes.length)
  bytes.set(new TextEncoder().encode(type), 4)
  let offset = 8
  for (const part of parts) {
    bytes.set(part, offset)
    offset += part.length
  }
  return bytes
}

const uint = (value: number, size = 4) => {
  const data = new Uint8Array(size)
  new DataView(data.buffer).setUint32(size - 4, value)
  return data
}

const track = (id: number, kind: string, timecodeId?: number) => {
  const header = new Uint8Array(24)
  new DataView(header.buffer).setUint32(12, id)
  return box(
    'trak',
    box('tkhd', header),
    box(
      'mdia',
      box('hdlr', new Uint8Array(8), new TextEncoder().encode(kind)),
      ...(kind === 'tmcd'
        ? [box('minf', box('stbl', box('stsd', uint(0), uint(1), box('tmcd'))))]
        : [])
    ),
    ...(timecodeId ? [box('tref', box('tmcd', uint(timecodeId)))] : [])
  )
}

test('reconciles MP4 identities using container references and Mediabunny enumeration order', async () => {
  const input = new Blob([box('moov', box('mvhd'), track(6, 'tmcd'), track(17, 'vide', 6))])
  const inventory = await (await inspectMp4(input))?.readTracks()
  const exposed = [{ id: 1, type: 'video' }]
  expect(inspectTrackPreservation('crop', inventory, exposed)).toEqual({ omittedTimecode: true })
  expect(() => inspectTrackPreservation('optimize', inventory, exposed)).toThrow(MediaError)
  expect(inspectTrackPreservation('remove-audio', inventory, exposed)).toEqual({
    omittedTimecode: false,
  })
})

test('permits ordinary MP4 and multiple audio tracks and protects unknown, subtitle and extra video tracks', () => {
  const expose = [
    { id: 1, type: 'video' },
    { id: 2, type: 'audio' },
    { id: 3, type: 'audio' },
  ]
  const inventory = ['vide', 'soun', 'soun'].map((kind, index) => ({
    id: 30 + index,
    kind,
    timecodeIds: [],
  }))
  expect(inspectTrackPreservation('optimize', inventory, expose)).toEqual({
    omittedTimecode: false,
  })
  for (const kind of ['tmcd', 'text', 'sbtl', 'auxv', 'meta']) {
    expect(() =>
      inspectTrackPreservation('crop', [...inventory, { id: 99, kind, timecodeIds: [] }], expose)
    ).toThrow(MediaError)
  }
  expect(() =>
    inspectTrackPreservation(
      'crop',
      [...inventory, { id: 99, kind: 'vide', timecodeIds: [] }],
      [...expose, { id: 4, type: 'video' }]
    )
  ).toThrow(MediaError)
})

test('the EBML inventory detects subtitles omitted by an audio/video-only track list', async () => {
  const source = new Blob([
    Uint8Array.of(
      0x1a,
      0x45,
      0xdf,
      0xa3,
      0x80, // EBML
      0x18,
      0x53,
      0x80,
      0x67,
      0xff, // Segment with unknown length
      0x16,
      0x54,
      0xae,
      0x6b,
      0x90, // Tracks
      0xae,
      0x86,
      0xd7,
      0x81,
      0x01,
      0x83,
      0x81,
      0x01, // Video
      0xae,
      0x86,
      0xd7,
      0x81,
      0x02,
      0x83,
      0x81,
      0x11 // Subtitles
    ),
  ])
  const inventory = await inspectMatroskaTracks(source)
  expect(inventory?.map(({ id, kind }) => [id, kind])).toEqual([
    [1, 'vide'],
    [2, 'other'],
  ])
  expect(() => inspectTrackPreservation('crop', inventory, [{ id: 1, type: 'video' }])).toThrow(
    MediaError
  )
})

test('rejects unsafe conversion omissions and distinguishes unavailable decoders and encoders', () => {
  const video = { id: 1, type: 'video' }
  const audio = { id: 2, type: 'audio', isAudioTrack: () => true }
  const discarded = (reason: DiscardedTrack['reason']) => ({
    track: audio as DiscardedTrack['track'],
    reason,
  })
  const conversion = {
    isValid: true,
    utilizedTracks: [video],
    discardedTracks: [discarded('discarded_by_user')],
  }
  expect(() => assertConversionPreservesTracks([video, audio], conversion, false)).not.toThrow()
  expect(() => assertConversionPreservesTracks([video, audio], conversion, true)).toThrow(
    MediaError
  )

  for (const [reason, key] of [
    ['undecodable_source_codec', K.videoProcessingDecoder],
    ['no_encodable_target_codec', K.videoProcessingEncoder],
  ] as const) {
    let error: unknown
    try {
      assertConversionPreservesTracks(
        [video, audio],
        { ...conversion, discardedTracks: [discarded(reason)] },
        true
      )
    } catch (cause) {
      error = cause
    }
    expect(error).toHaveProperty('key', key)
  }
})

test('only optional preparation can fall back and it uses the original upload limit', () => {
  const original = { size: 12, limit: 15 }
  for (const key of [
    K.videoSourceUnsupported,
    K.videoProcessingDecoder,
    K.videoProcessingEncoder,
    K.videoCropInvalidTracks,
    K.videoProcessingAnalysisLimit,
  ]) {
    const error = new MediaError(key)
    expect(originalVideoOnOptimizationFailure('optimize', error, original)).toEqual({
      status: 'original',
      size: 12,
    })
    expect(
      originalVideoOnOptimizationFailure('optimize', error, { ...original, limit: 10 })
    ).toEqual({ status: 'oversized' })
    expect(
      originalVideoOnOptimizationFailure(videoOperation({}, false), error, original)
    ).toBeUndefined()
    expect(
      originalVideoOnOptimizationFailure(videoOperation(undefined, true), error, original)
    ).toBeUndefined()
    expect(
      originalVideoOnOptimizationFailure(videoOperation({}, true), error, original)
    ).toBeUndefined()
  }
  for (const error of [
    new MediaError(K.videoSourceMalformed),
    new MediaError(K.videoDownloadFailed),
    new MediaError(K.videoSourceRangeFailed),
    new DOMException('Cancelled', 'AbortError'),
    new Error('Unexpected'),
  ]) {
    expect(originalVideoOnOptimizationFailure('optimize', error, original)).toBeUndefined()
  }
})
