import {
  ALL_FORMATS,
  BlobSource,
  Conversion,
  canEncodeAudio,
  canEncodeVideo,
  EncodedPacketSink,
  HLS,
  Input,
  type InputVideoTrack,
  MATROSKA,
  MP4,
  Mp4OutputFormat,
  Output,
  QTFF,
  Quality,
  StreamTarget,
  UnsupportedInputFormatError,
  UrlSource,
  VideoSampleSink,
  WEBM,
} from 'mediabunny'
import type { ResolvedVideoOptimization } from '@/core/config/assetOptimization'
import { formatBytesForMessage } from '@/core/config/uploadMaxSize'
import { isVideoSourcePath } from '@/core/endpointPaths'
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
import { remoteVideoHeaders } from './videoRangeSource'

function requiresColorManagement(color: VideoColorSpaceInit) {
  return (
    ['pq', 'hlg', 'smpte2084', 'arib-std-b67'].includes(color.transfer ?? '') ||
    ['bt2020', 'smpte432', 'smpte431'].includes(color.primaries ?? '') ||
    String(color.matrix) === 'bt2020-ncl'
  )
}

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

const MAX_SOURCE_BYTES = 1024 * 1024 * 1024

type RequestMessage = {
  id: number
  source: { type: 'file'; file: File } | { type: 'url'; url: string }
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
  void process(event.data)
})

const PAGE_BYTES = 2 * 1024 * 1024
const MAX_OUTPUT_BYTES = 100_000_000
const MAX_VIDEO_PACKETS = 500_000

const FILE_FORMATS = ALL_FORMATS.filter((format) => format !== HLS)

async function process(message: RequestMessage): Promise<void> {
  let input: Input | undefined
  let conversion: Conversion | undefined
  let originalForFallback: { size: number; limit: number } | undefined
  const operation = videoOperation(message?.crop, message?.optimization?.removeAudio === true)
  try {
    if (!message?.source) throw new MediaError(K.videoCropMissingSource)
    let source: BlobSource | UrlSource
    if (message.source.type === 'file' && message.source.file instanceof File) {
      source = new BlobSource(message.source.file)
    } else if (message.source.type === 'url') {
      const url = new URL(message.source.url)
      const sameOriginVideoRoute =
        url.origin === self.location.origin && isVideoSourcePath(url.pathname)
      if ((url.protocol !== 'https:' && !sameOriginVideoRoute) || url.username || url.password) {
        throw new MediaError(K.videoCropUnsupportedUrl)
      }
      source = new UrlSource(url, {
        maxCacheSize: 32 * 1024 * 1024,
        parallelism: 2,
        getRetryDelay: (attempt) => (attempt <= 2 ? attempt : null),
        fetchFn: async (request, init) => {
          try {
            const response = await fetch(request, init)
            if (!response.ok) {
              await response.body?.cancel().catch(() => undefined)
              throw new MediaError(K.videoDownloadFailed)
            }
            return response
          } catch (error) {
            if (init?.signal?.aborted) throw error
            throw new MediaError(K.videoDownloadFailed)
          }
        },
      })
    } else {
      throw new MediaError(K.videoCropMissingFile)
    }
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
    if (audioOnlyEdit && audioTracks.length === 0) {
      if (sourceSize > uploadLimit) {
        throw new MediaError(K.videoProcessingSize, { size: formatBytesForMessage(uploadLimit) })
      }
      worker.postMessage({ id: message.id, type: 'unchanged', size: sourceSize })
      return
    }
    const declaredDuration = await input.getDurationFromMetadata(retainedTracks)
    if (declaredDuration && declaredDuration > 30 * 60) {
      throw new MediaError(K.videoCropDurationLimit)
    }
    const sourceDuration = await input.computeDuration(retainedTracks)
    if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) {
      throw new MediaError(K.videoSourceMalformed)
    }

    if (sourceDuration > 30 * 60) throw new MediaError(K.videoCropDurationLimit)
    const [codecString, audioCodecs, stats, rates] = await Promise.all([
      videoTrack.getCodecParameterString(),
      Promise.all(audioTracks.map((track) => track.getCodec())),
      !audioOnlyEdit &&
        videoTrack.computePacketStats(message.optimization ? MAX_VIDEO_PACKETS + 1 : 256),
      !audioOnlyEdit &&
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
      videoCompatible,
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
    const plan = audioOnlyEdit
      ? {
          ...initialPlan,
          mode: 'remux' as const,
          dimensions: { width: sourceWidth, height: sourceHeight },
          cap: undefined,
          rejectGrowth: false,
        }
      : initialPlan.cap && timeResolution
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
        (videoCodec === 'hevc' &&
          (!hevcConfig || hevcConfig.length < 23 || (hevcConfig[17] & 7) > 0))
      ) {
        throw new MediaError(K.videoProcessingColor)
      }
      if (await videoTrack.canBeTransparent()) {
        throw new MediaError(K.videoProcessingTracks)
      }
      if (
        dimensions.width < 2 ||
        dimensions.height < 2 ||
        codedWidth * codedHeight > 9_000_000 ||
        sourceWidth * sourceHeight > 9_000_000 ||
        dimensions.width * dimensions.height > 9_000_000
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
    const audioQuality = new Quality({ bitrate: 192_000, bitrateMode: 'variable' })
    let aacFallback: Promise<void> | undefined
    for (const audioTrack of keepAudio ? audioTracks : []) {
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

    const parts: Blob[] = []
    const pages = new Map<number, Uint8Array<ArrayBuffer>>()
    let size = 0
    let tooLarge = false
    const checkSize = (end: number) => {
      size = Math.max(size, end)
      if (size > maxOutputBytes) {
        tooLarge = true
        throw new RangeError('Video processing output exceeds the size limit.')
      }
    }
    // A regular Fast Start MP4 patches its reserved metadata and media header in-place.
    const target = new StreamTarget(
      new WritableStream({
        write({ data, position }) {
          checkSize(position + data.length)
          for (let offset = 0; offset < data.length; ) {
            const index = Math.floor(position / PAGE_BYTES)
            const start = position % PAGE_BYTES
            const count = Math.min(data.length - offset, PAGE_BYTES - start)
            let page = pages.get(index)
            if (!page) {
              page = new Uint8Array(Math.min(PAGE_BYTES, maxOutputBytes - index * PAGE_BYTES))
              pages.set(index, page)
            }
            page.set(data.subarray(offset, offset + count), start)
            offset += count
            position += count
          }
        },
      })
    )
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'reserve' }),
      target,
    })
    const selectFrame =
      plan.cap && timeResolution && createFrameRateLimiter(plan.cap, timeResolution)
    const videoEnd = selectFrame && (await videoTrack.computeDuration())
    conversion = await Conversion.init({
      input,
      output,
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
      if (!tooLarge) throw error
    }
    if (tooLarge || size > maxOutputBytes)
      throw new MediaError(K.videoProcessingSize, {
        size: formatBytesForMessage(maxOutputBytes),
      })
    for (let offset = 0; offset < size; offset += PAGE_BYTES) {
      const index = offset / PAGE_BYTES
      const length = Math.min(PAGE_BYTES, size - offset)
      parts.push(new Blob([pages.get(index)?.subarray(0, length) ?? new Uint8Array(length)]))
      pages.delete(index)
    }
    const blob = new Blob(parts, { type: 'video/mp4' })
    if (blob.size === 0) throw new MediaError(K.videoCropEmptyOutput)
    if (!(await inspectMp4(blob))?.fastStart) {
      throw new MediaError(K.videoProcessingFailed)
    }
    if (plan.rejectGrowth && blob.size > sourceSize) {
      throw new MediaError(K.videoProcessingNoSavings)
    }

    const outputInput = new Input({
      source: new BlobSource(blob),
      formats: ALL_FORMATS,
    })
    try {
      const [outputVideo, outputAudio, duration] = await Promise.all([
        outputInput.getPrimaryVideoTrack(),
        outputInput.getAudioTracks(),
        outputInput.computeDuration(),
      ])
      if (
        !outputVideo ||
        (await outputVideo.getCodec()) !== (audioOnlyEdit ? videoCodec : 'avc') ||
        outputAudio.length !== (keepAudio ? audioTracks.length : 0) ||
        (await Promise.all(outputAudio.map((track) => track.getCodec()))).some(
          (codec) => codec !== 'aac'
        )
      ) {
        throw new MediaError(K.videoCropInvalidTracks)
      }
      const width = await outputVideo.getDisplayWidth()
      const height = await outputVideo.getDisplayHeight()
      if (width !== dimensions.width || height !== dimensions.height) {
        throw new MediaError(K.videoCropOutputDimensions)
      }
      if (Math.abs(duration - sourceDuration) > 0.25) {
        throw new MediaError(K.videoCropOutputDuration)
      }
      if (plan.cap) {
        const outputRates = await outputVideo.computeFrameRateMetrics({
          targetPacketCount: MAX_VIDEO_PACKETS + 1,
        })
        if (outputRates.probedPacketCount > 1 && outputRates.maxFrameRate > plan.cap * 1.001) {
          throw new MediaError(K.videoProcessingFailed)
        }
      }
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
    } finally {
      outputInput.dispose()
    }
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
