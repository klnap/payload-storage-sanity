import {
  ALL_FORMATS,
  BlobSource,
  Conversion,
  canEncodeAudio,
  canEncodeVideo,
  EncodedPacketSink,
  HLS,
  Input,
  type InputAudioTrack,
  type InputVideoTrack,
  MATROSKA,
  MP4,
  Mp4OutputFormat,
  Output,
  QTFF,
  Quality,
  UnsupportedInputFormatError,
  VideoSampleSink,
  WEBM,
} from 'mediabunny'
import type { ResolvedVideoOptimization } from '@/core/config/assetOptimization'
import { formatBytesForMessage } from '@/core/config/uploadMaxSize'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { inspectMp4 } from '@/core/processing/isoMedia'
import { inspectMatroskaTracks } from '@/core/processing/matroska'
import { createFrameRateLimiter, planVideoProcessing } from '@/core/processing/videoPlan'
import {
  assertConversionPreservesTracks,
  inspectTrackPreservation,
  originalVideoOnOptimizationFailure,
  videoOperation,
} from '@/core/processing/videoPolicy'
import { normalizeVideoCrop } from './videoCropGeometry'
import { createOutputBuffer } from './videoCropOutput'
import { createVideoSource, type VideoSourceRequest } from './videoCropSource'
import { remoteVideoHeaders } from './videoRangeSource'

async function measureLimitedRate(track: InputVideoTrack, limit: number, timeResolution: number) {
  const sink = new EncodedPacketSink(track)
  const timestamps: number[] = []
  for await (const packet of sink.packets(undefined, undefined, { metadataOnly: true })) {
    timestamps.push(Math.max(0, packet.timestamp))
  }
  timestamps.sort((a, b) => a - b)
  const select = createFrameRateLimiter(limit, timeResolution)
  let count = 0
  let first = 0
  let last = 0
  for (const timestamp of timestamps) {
    if (!select(timestamp)) continue
    if (count === 0) first = timestamp
    last = timestamp
    count++
  }
  return count > 1 ? (count - 1) / (last - first) : limit
}

function requiresColorManagement(color: VideoColorSpaceInit) {
  return (
    ['pq', 'hlg', 'smpte2084', 'arib-std-b67'].includes(color.transfer ?? '') ||
    ['bt2020', 'smpte432', 'smpte431'].includes(color.primaries ?? '') ||
    String(color.matrix) === 'bt2020-ncl'
  )
}

const MAX_SOURCE_BYTES = 1024 * 1024 * 1024
const MAX_OUTPUT_BYTES = 100_000_000
const MAX_VIDEO_PACKETS = 500_000
const MAX_DURATION_SECONDS = 30 * 60
const MAX_TRANSCODE_PIXELS = 9_000_000

type RequestMessage = {
  id: number
  source: VideoSourceRequest
  crop?: { left: number; top: number; width: number; height: number }
  optimization?: Exclude<ResolvedVideoOptimization, false>
  maxOutputBytes?: number
}

type WorkerScope = {
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<RequestMessage>) => void
  ) => void
  postMessage: (message: unknown, transfer?: Transferable[]) => void
}
const worker = self as unknown as WorkerScope
worker.addEventListener('message', (event: MessageEvent<RequestMessage>) => {
  void processVideo(event.data)
})

const FILE_FORMATS = ALL_FORMATS.filter((format) => format !== HLS)

type TranscodeFacts = {
  videoTrack: InputVideoTrack
  videoCodec: string | null
  codecString: string | null
  dimensions: { width: number; height: number }
  source: { width: number; height: number; codedWidth: number; codedHeight: number }
  quality: Quality
}

/** Checks the decoder, encoder, color and pixel limits before a transcode starts. */
async function assertTranscodable({
  videoTrack,
  videoCodec,
  codecString,
  dimensions,
  source,
  quality,
}: TranscodeFacts) {
  const color = await videoTrack.getColorSpace()
  const decoderConfig = await videoTrack.getDecoderConfig()
  const description = decoderConfig?.description
  const hevcConfig = ArrayBuffer.isView(description)
    ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
    : description && new Uint8Array(description)
  // HDR can also be present in Main 10 and Dolby Vision streams with missing color tags.
  if (
    requiresColorManagement(color) ||
    /^dv/i.test(codecString ?? '') ||
    (videoCodec === 'hevc' && (!hevcConfig || hevcConfig.length < 23 || (hevcConfig[17] & 7) > 0))
  ) {
    throw new MediaError(K.videoProcessingColor)
  }
  if (await videoTrack.canBeTransparent()) {
    throw new MediaError(K.videoProcessingTracks)
  }
  if (
    dimensions.width < 2 ||
    dimensions.height < 2 ||
    source.codedWidth * source.codedHeight > MAX_TRANSCODE_PIXELS ||
    source.width * source.height > MAX_TRANSCODE_PIXELS ||
    dimensions.width * dimensions.height > MAX_TRANSCODE_PIXELS
  ) {
    throw new MediaError(K.videoCropSourcePixelLimit)
  }
  if (!(await videoTrack.canDecode())) throw new MediaError(K.videoProcessingDecoder)
  if (!(await canEncodeVideo('avc', { ...dimensions, quality }))) {
    throw new MediaError(K.videoProcessingEncoder)
  }
  const sample = await new VideoSampleSink(videoTrack).getSample(
    await videoTrack.getFirstTimestamp()
  )
  if (!sample) throw new MediaError(K.videoProcessingCodec)
  const unsafeColor = requiresColorManagement(sample.colorSpace)
  sample.close()
  if (unsafeColor) throw new MediaError(K.videoProcessingColor)
}

/** Confirms every kept audio track can be encoded to AAC, loading the fallback encoder when needed. */
async function assertAudioEncodable(audioTracks: InputAudioTrack[], audioQuality: Quality) {
  let aacFallback: Promise<void> | undefined
  for (const audioTrack of audioTracks) {
    if ((await audioTrack.getCodec()) === 'aac') continue
    const [numberOfChannels, sampleRate, decodable] = await Promise.all([
      audioTrack.getNumberOfChannels(),
      audioTrack.getSampleRate(),
      audioTrack.canDecode(),
    ])
    const config = { numberOfChannels, sampleRate, quality: audioQuality }
    if (!decodable) throw new MediaError(K.videoProcessingAudio)
    if (!(await canEncodeAudio('aac', config))) {
      aacFallback ??= import('@mediabunny/aac-encoder').then(({ registerAacEncoder }) =>
        registerAacEncoder()
      )
      await aacFallback.catch(() => {
        throw new MediaError(K.videoProcessingAudio)
      })
      if (await canEncodeAudio('aac', config)) continue
      throw new MediaError(K.videoProcessingAudio)
    }
  }
}

/** Reads the finished file back and checks it against the expected tracks, size and rate. */
async function verifyOutputFile(
  blob: Blob,
  expected: {
    expectedCodec: string | null
    audioCount: number
    dimensions: { width: number; height: number }
    sourceDuration: number
    cap?: number
  }
) {
  const outputInput = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
  try {
    const [outputVideo, outputAudio, duration] = await Promise.all([
      outputInput.getPrimaryVideoTrack(),
      outputInput.getAudioTracks(),
      outputInput.computeDuration(),
    ])
    if (
      !outputVideo ||
      (await outputVideo.getCodec()) !== expected.expectedCodec ||
      outputAudio.length !== expected.audioCount ||
      (await Promise.all(outputAudio.map((track) => track.getCodec()))).some(
        (codec) => codec !== 'aac'
      )
    ) {
      throw new MediaError(K.videoCropInvalidTracks)
    }
    const width = await outputVideo.getDisplayWidth()
    const height = await outputVideo.getDisplayHeight()
    if (width !== expected.dimensions.width || height !== expected.dimensions.height) {
      throw new MediaError(K.videoCropOutputDimensions)
    }
    if (Math.abs(duration - expected.sourceDuration) > 0.25) {
      throw new MediaError(K.videoCropOutputDuration)
    }
    if (expected.cap) {
      const outputRates = await outputVideo.computeFrameRateMetrics({
        targetPacketCount: MAX_VIDEO_PACKETS + 1,
      })
      if (outputRates.probedPacketCount > 1 && outputRates.maxFrameRate > expected.cap * 1.001) {
        throw new MediaError(K.videoProcessingFailed)
      }
    }
    return { width, height, duration }
  } finally {
    outputInput.dispose()
  }
}

async function processVideo(message: RequestMessage): Promise<void> {
  let input: Input | undefined
  let conversion: Conversion | undefined
  let originalForFallback: { size: number; limit: number } | undefined
  const operation = videoOperation(message?.crop, message?.optimization?.removeAudio === true)
  try {
    if (!message?.source) throw new MediaError(K.videoCropMissingSource)
    const source = createVideoSource(message.source, () => self.location.origin)
    const uploadLimit = message.maxOutputBytes ?? Infinity
    const maxOutputBytes = Math.min(MAX_OUTPUT_BYTES, uploadLimit)
    const sourceSize = await source.getSizeOrNull()
    if (sourceSize === null) throw new MediaError(K.videoProcessingInput)
    if (sourceSize > MAX_SOURCE_BYTES) {
      if (message.source.type === 'file' && message.optimization) {
        originalForFallback = { size: sourceSize, limit: uploadLimit }
      }
      throw new MediaError(K.videoCropSourceFileLimit)
    }
    input = new Input({ source, formats: FILE_FORMATS })
    let format: Awaited<ReturnType<Input['getFormat']>>
    try {
      format = await input.getFormat()
    } catch (error) {
      if (error instanceof MediaError) throw error
      if (!(error instanceof UnsupportedInputFormatError)) {
        throw new MediaError(K.videoSourceMalformed)
      }
      if (message.source.type === 'file') {
        const prefix = new Uint8Array(await message.source.file.slice(0, 12).arrayBuffer())
        const box = String.fromCharCode(...prefix.subarray(4, 8))
        if (
          ['ftyp', 'moov', 'mdat', 'wide'].includes(box) ||
          (prefix.byteLength >= 4 && new DataView(prefix.buffer).getUint32(0) === 0x1a45dfa3)
        ) {
          throw new MediaError(K.videoSourceMalformed)
        }
        originalForFallback = { size: sourceSize, limit: uploadLimit }
      }
      throw new MediaError(K.videoSourceUnsupported)
    }
    const [videoTracks, audioTracks, tracks] = await Promise.all([
      input.getVideoTracks(),
      input.getAudioTracks(),
      input.getTracks(),
    ]).catch((error: unknown) => {
      if (error instanceof MediaError) throw error
      throw new MediaError(K.videoSourceMalformed)
    })
    if (videoTracks.length === 0) {
      throw new MediaError(K.videoSourceMalformed)
    }
    const videoTrack = videoTracks[0]
    const [sourceWidth, sourceHeight, codedWidth, codedHeight] = await Promise.all([
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      videoTrack.getCodedWidth(),
      videoTrack.getCodedHeight(),
    ])
    const crop = message.crop && normalizeVideoCrop(message.crop, sourceWidth, sourceHeight)
    const cropped = crop ?? { width: sourceWidth, height: sourceHeight }
    const keepAudio = !message.optimization?.removeAudio
    const retainedTracks = [...videoTracks, ...(keepAudio ? audioTracks : [])]
    const isoSource = format === MP4 || format === QTFF
    const file = message.source.type === 'file' ? message.source.file : undefined
    const headerSource =
      message.source.type === 'file'
        ? message.source.file
        : remoteVideoHeaders(message.source.url, sourceSize)
    const [videoCodec, iso] = await Promise.all([
      videoTrack.getCodec(),
      isoSource ? inspectMp4(headerSource) : undefined,
    ])
    if (file && message.optimization && (!isoSource || iso)) {
      originalForFallback = { size: sourceSize, limit: uploadLimit }
    }
    if (isoSource && !iso) throw new MediaError(K.videoSourceMalformed)
    // Reconcile tracks omitted by the demuxer before approving a transformation.
    const inventory = iso
      ? await iso.readTracks()
      : format === MATROSKA || format === WEBM
        ? await inspectMatroskaTracks(headerSource)
        : undefined
    const { omittedTimecode } = inspectTrackPreservation(operation, inventory, tracks)
    const audioOnlyEdit = operation === 'remove-audio'
    const declaredDuration = await input.getDurationFromMetadata(retainedTracks)
    if (declaredDuration && declaredDuration > MAX_DURATION_SECONDS) {
      throw new MediaError(K.videoCropDurationLimit)
    }
    const sourceDuration = await input.computeDuration(retainedTracks)
    if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) {
      throw new MediaError(K.videoSourceMalformed)
    }

    if (sourceDuration > MAX_DURATION_SECONDS) throw new MediaError(K.videoCropDurationLimit)
    const [codecString, audioCodecs, stats, rates] = await Promise.all([
      videoTrack.getCodecParameterString(),
      Promise.all(audioTracks.map((track) => track.getCodec())),
      videoTrack.computePacketStats(message.optimization ? MAX_VIDEO_PACKETS + 1 : 256),
      message.optimization &&
        videoTrack.computeFrameRateMetrics({ targetPacketCount: MAX_VIDEO_PACKETS + 1 }),
    ])
    if (rates && rates.probedPacketCount > MAX_VIDEO_PACKETS) {
      throw new MediaError(K.videoProcessingAnalysisLimit)
    }
    const videoCompatible =
      videoCodec === 'avc' && /^avc[13]\.(42|4d|58|64)/i.test(codecString ?? '')
    const audioCompatible = audioCodecs.every((codec) => codec === 'aac')
    const sourceProperties = {
      policy: message.optimization,
      dimensions: cropped,
      // Audio-only edits can keep the original codec when no video settings require encoding.
      videoCompatible: videoCompatible || audioOnlyEdit,
      audioCompatible,
      hasAudio: audioTracks.length > 0,
      fastStart: format === MP4 && file?.type === 'video/mp4' && iso?.fastStart === true,
      crop: Boolean(crop),
      averageFps:
        rates && rates.probedPacketCount > 1
          ? rates.averageFrameRate
          : stats
            ? stats.averagePacketRate
            : 0,
      peakFps: rates && rates.probedPacketCount > 1 ? rates.maxFrameRate : 0,
      sourceBitrate: stats ? stats.averageBitrate : 0,
    }
    const initialPlan = planVideoProcessing(sourceProperties)
    const timeResolution = initialPlan.cap ? await videoTrack.getTimeResolution() : undefined
    const plan =
      initialPlan.cap && timeResolution
        ? planVideoProcessing({
            ...sourceProperties,
            limitedFps: await measureLimitedRate(videoTrack, initialPlan.cap, timeResolution),
          })
        : initialPlan
    if (plan.mode === 'original') {
      if (sourceSize > uploadLimit) {
        throw new MediaError(K.videoProcessingSize, {
          size: formatBytesForMessage(uploadLimit),
        })
      }
      worker.postMessage({ id: message.id, type: 'unchanged', size: sourceSize })
      return
    }

    const { dimensions } = plan
    const transcode = plan.mode === 'transcode'
    const quality = new Quality({ bitrate: plan.bitrate, bitrateMode: 'variable' })
    if (transcode) {
      await assertTranscodable({
        videoTrack,
        videoCodec,
        codecString,
        dimensions,
        source: { width: sourceWidth, height: sourceHeight, codedWidth, codedHeight },
        quality,
      })
    }
    const audioQuality = new Quality({ bitrate: 192_000, bitrateMode: 'variable' })
    await assertAudioEncodable(keepAudio ? audioTracks : [], audioQuality)

    const output = createOutputBuffer(maxOutputBytes)
    const selectFrame =
      plan.cap && timeResolution && createFrameRateLimiter(plan.cap, timeResolution)
    const videoEnd = selectFrame && (await videoTrack.computeDuration())
    conversion = await Conversion.init({
      input,
      output: new Output({
        format: new Mp4OutputFormat({ fastStart: 'reserve' }),
        target: output.target,
      }),
      tracks: 'all',
      trim: transcode ? { start: 0 } : undefined,
      copy: transcode || (keepAudio && !audioCompatible) ? undefined : { mode: 'forced' },
      video: transcode
        ? {
            crop,
            ...dimensions,
            // The target differs from the computed aspect ratio only by even-pixel rounding.
            fit: 'fill',
            process: selectFrame
              ? (sample) => {
                  if (!selectFrame(sample.timestamp)) return null
                  // Keep the original tail when the last input frames are dropped.
                  if (videoEnd && plan.cap && videoEnd - sample.timestamp <= 2 / plan.cap) {
                    sample.setDuration(Math.max(sample.duration, videoEnd - sample.timestamp))
                  }
                  return sample
                }
              : undefined,
            forceTranscode: true,
            codec: 'avc',
            quality,
            allowTransformationMetadata: false,
          }
        : audioOnlyEdit
          ? {}
          : { codec: 'avc' },
      audio: async (track) =>
        keepAudio
          ? (await track.getCodec()) === 'aac'
            ? { codec: 'aac' }
            : { codec: 'aac', quality: audioQuality }
          : { discard: true },
      showWarnings: false,
    })
    assertConversionPreservesTracks(tracks, conversion, keepAudio)

    conversion.onProgress = (progress, processedTime) => {
      worker.postMessage({ id: message.id, type: 'progress', progress, processedTime })
    }
    try {
      await conversion.execute()
    } catch (error) {
      // Stopping at the size limit is reported by toBlob, which knows the limit was reached.
      if (!output.tooLarge) throw error
    }
    const blob = output.toBlob()
    if (blob.size === 0) throw new MediaError(K.videoCropEmptyOutput)
    if (!(await inspectMp4(blob))?.fastStart) {
      throw new MediaError(K.videoProcessingFailed)
    }
    if (plan.rejectGrowth && blob.size > sourceSize) {
      throw new MediaError(K.videoProcessingNoSavings)
    }

    const { width, height, duration } = await verifyOutputFile(blob, {
      expectedCodec: audioOnlyEdit && !transcode ? videoCodec : 'avc',
      audioCount: keepAudio ? audioTracks.length : 0,
      dimensions,
      sourceDuration,
      cap: plan.cap,
    })
    worker.postMessage({
      id: message.id,
      type: 'complete',
      blob,
      width,
      height,
      duration,
      crop,
      omittedTimecode,
    })
  } catch (error) {
    const fallback = originalVideoOnOptimizationFailure(operation, error, originalForFallback)
    if (fallback?.status === 'original') {
      worker.postMessage({ id: message.id, type: 'unchanged', size: fallback.size })
      return
    }
    if (fallback?.status === 'oversized' && originalForFallback) {
      worker.postMessage({
        id: message.id,
        type: 'error',
        key: K.videoProcessingSize,
        vars: { size: formatBytesForMessage(originalForFallback.limit) },
      })
      return
    }
    worker.postMessage({
      id: message?.id,
      type: 'error',
      key: error instanceof MediaError ? error.key : K.videoProcessingFailed,
      vars: error instanceof MediaError ? error.vars : undefined,
    })
  } finally {
    await conversion?.cancel().catch(() => undefined)
    input?.dispose()
  }
}
