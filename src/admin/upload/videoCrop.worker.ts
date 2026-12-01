import {
  ALL_FORMATS,
  BlobSource,
  Conversion,
  canEncodeAudio,
  canEncodeVideo,
  EncodedPacketSink,
  Input,
  type InputVideoTrack,
  MP4,
  Mp4OutputFormat,
  Output,
  QTFF,
  Quality,
  StreamTarget,
  UrlSource,
  VideoSampleSink,
} from 'mediabunny'
import { formatBytesForMessage } from '@/core/config/uploadMaxSize'
import type { ResolvedVideoOptimization } from '@/core/config/videoOptimization'
import { isVideoSourcePath } from '@/core/endpointPaths'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { normalizeVideoCrop } from './videoCropGeometry'
import { inspectMp4 } from './videoMp4'
import {
  createFrameRateLimiter,
  planVideoProcessing,
  VideoProcessingError,
} from './videoOptimization'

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

function remoteMp4Headers(url: string, size: number) {
  let start = 0
  let cache = new Uint8Array(0)
  let requests = 0
  return {
    size,
    async read(offset: number, end: number) {
      if (offset >= start && end <= start + cache.byteLength) {
        return cache.slice(offset - start, end - start).buffer
      }
      if (++requests > 128) throw new VideoProcessingError(K.videoProcessingTracks)
      const length = Math.min(16 * 1024, size - offset)
      const response = await fetch(url, {
        headers: { Range: `bytes=${offset}-${offset + length - 1}` },
        signal: AbortSignal.timeout(5000),
      })
      const range = response.headers.get('Content-Range')
      if (
        response.status !== 206 ||
        !response.body ||
        (range && !range.startsWith(`bytes ${offset}-`))
      ) {
        await response.body?.cancel()
        throw new VideoProcessingError(K.videoProcessingTracks)
      }
      const reader = response.body.getReader()
      const bytes = new Uint8Array(length)
      let count = 0
      try {
        while (count < length) {
          const { value, done } = await reader.read()
          if (done) break
          const part = value.subarray(0, length - count)
          bytes.set(part, count)
          count += part.byteLength
        }
      } finally {
        void reader.cancel().catch(() => undefined)
      }
      start = offset
      cache = bytes.subarray(0, count)
      return cache.slice(0, end - offset).buffer
    },
  }
}

async function process(message: RequestMessage): Promise<void> {
  let input: Input | undefined
  let conversion: Conversion | undefined
  try {
    if (!message?.source) throw new VideoProcessingError(K.videoProcessingInput)
    let source: BlobSource | UrlSource
    if (message.source.type === 'file' && message.source.file instanceof File) {
      source = new BlobSource(message.source.file)
    } else if (message.source.type === 'url') {
      const url = new URL(message.source.url)
      const sameOriginVideoRoute =
        url.origin === self.location.origin && isVideoSourcePath(url.pathname)
      if ((url.protocol !== 'https:' && !sameOriginVideoRoute) || url.username || url.password) {
        throw new VideoProcessingError(K.videoProcessingInput)
      }
      source = new UrlSource(url, {
        maxCacheSize: 32 * 1024 * 1024,
        parallelism: 2,
        getRetryDelay: (attempt) => (attempt <= 2 ? attempt : null),
        fetchFn: async (request, init) => {
          try {
            return await fetch(request, init)
          } catch (error) {
            if (init?.signal?.aborted) throw error
            throw new VideoProcessingError(K.videoProcessingInput)
          }
        },
      })
    } else {
      throw new VideoProcessingError(K.videoProcessingInput)
    }
    const maxOutputBytes = Math.min(MAX_OUTPUT_BYTES, message.maxOutputBytes ?? MAX_OUTPUT_BYTES)
    const sourceSize = await source.getSizeOrNull()
    if (sourceSize === null || sourceSize > MAX_SOURCE_BYTES) {
      throw new VideoProcessingError(K.videoProcessingInput)
    }
    input = new Input({ source, formats: ALL_FORMATS })
    const [videoTracks, audioTracks, tracks, format] = await Promise.all([
      input.getVideoTracks(),
      input.getAudioTracks(),
      input.getTracks(),
      input.getFormat(),
    ])
    if (videoTracks.length !== 1) {
      throw new VideoProcessingError(K.videoProcessingInput)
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
    const retainedTracks = [videoTrack, ...(keepAudio ? audioTracks : [])]
    const sourceDuration = await input.computeDuration(retainedTracks)
    if (!Number.isFinite(sourceDuration) || sourceDuration <= 0 || sourceDuration > 30 * 60) {
      throw new VideoProcessingError(K.videoProcessingInput)
    }

    const isoSource = format === MP4 || format === QTFF
    const file = message.source.type === 'file' ? message.source.file : undefined
    const [videoCodec, codecString, audioCodecs, stats, rates, iso] = await Promise.all([
      videoTrack.getCodec(),
      videoTrack.getCodecParameterString(),
      Promise.all(audioTracks.map((track) => track.getCodec())),
      videoTrack.computePacketStats(message.optimization ? MAX_VIDEO_PACKETS + 1 : 256),
      message.optimization &&
        videoTrack.computeFrameRateMetrics({ targetPacketCount: MAX_VIDEO_PACKETS + 1 }),
      isoSource
        ? inspectMp4(
            message.source.type === 'file'
              ? message.source.file
              : remoteMp4Headers(message.source.url, sourceSize)
          )
        : undefined,
    ])
    if (rates && rates.probedPacketCount > MAX_VIDEO_PACKETS) {
      throw new VideoProcessingError(K.videoProcessingInput)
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
        rates && rates.probedPacketCount > 1 ? rates.averageFrameRate : stats.averagePacketRate,
      peakFps: rates && rates.probedPacketCount > 1 ? rates.maxFrameRate : 0,
      sourceBitrate: stats.averageBitrate,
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
      const uploadLimit = Math.min(message.maxOutputBytes ?? MAX_OUTPUT_BYTES, MAX_OUTPUT_BYTES)
      if (sourceSize > uploadLimit) {
        throw new VideoProcessingError(K.videoProcessingSize, {
          size: formatBytesForMessage(uploadLimit),
        })
      }
      worker.postMessage({ id: message.id, type: 'unchanged', size: sourceSize })
      return
    }

    const { dimensions } = plan
    const transcode = plan.mode === 'transcode'
    const quality = new Quality({ bitrate: plan.bitrate, bitrateMode: 'variable' })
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
      throw new VideoProcessingError(K.videoProcessingColor)
    }
    if (isoSource && iso?.tracks !== tracks.length) {
      throw new VideoProcessingError(K.videoProcessingTracks)
    }

    if (transcode) {
      if (await videoTrack.canBeTransparent()) {
        throw new VideoProcessingError(K.videoProcessingTracks)
      }
      if (
        dimensions.width < 2 ||
        dimensions.height < 2 ||
        codedWidth * codedHeight > 9_000_000 ||
        sourceWidth * sourceHeight > 9_000_000 ||
        dimensions.width * dimensions.height > 9_000_000
      ) {
        throw new VideoProcessingError(K.videoProcessingInput)
      }
      if (
        !(await videoTrack.canDecode()) ||
        !(await canEncodeVideo('avc', { ...dimensions, quality }))
      ) {
        throw new VideoProcessingError(K.videoProcessingCodec)
      }
      const sample = await new VideoSampleSink(videoTrack).getSample(
        await videoTrack.getFirstTimestamp()
      )
      if (!sample) throw new VideoProcessingError(K.videoProcessingCodec)
      const unsafeColor = requiresColorManagement(sample.colorSpace)
      sample.close()
      if (unsafeColor) throw new VideoProcessingError(K.videoProcessingColor)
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
      if (!decodable) throw new VideoProcessingError(K.videoProcessingAudio)
      if (!(await canEncodeAudio('aac', config))) {
        aacFallback ??= import('@mediabunny/aac-encoder').then(({ registerAacEncoder }) =>
          registerAacEncoder()
        )
        await aacFallback.catch(() => {
          throw new VideoProcessingError(K.videoProcessingAudio)
        })
        if (await canEncodeAudio('aac', config)) continue
        throw new VideoProcessingError(K.videoProcessingAudio)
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
      trim: { start: 0 },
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
        : { codec: 'avc' },
      audio: async (track) =>
        keepAudio
          ? (await track.getCodec()) === 'aac'
            ? { codec: 'aac' }
            : { codec: 'aac', quality: audioQuality }
          : { discard: true },
      showWarnings: false,
    })
    if (
      !conversion.isValid ||
      tracks.some(
        (track) =>
          (keepAudio || !track.isAudioTrack()) && !conversion?.utilizedTracks.includes(track)
      )
    ) {
      throw new VideoProcessingError(K.videoProcessingTracks)
    }

    conversion.onProgress = (progress, processedTime) => {
      worker.postMessage({ id: message.id, type: 'progress', progress, processedTime })
    }
    try {
      await conversion.execute()
    } catch (error) {
      if (!tooLarge) throw error
    }
    if (tooLarge || size > maxOutputBytes)
      throw new VideoProcessingError(K.videoProcessingSize, {
        size: formatBytesForMessage(maxOutputBytes),
      })
    for (let offset = 0; offset < size; offset += PAGE_BYTES) {
      const index = offset / PAGE_BYTES
      const length = Math.min(PAGE_BYTES, size - offset)
      parts.push(new Blob([pages.get(index)?.subarray(0, length) ?? new Uint8Array(length)]))
      pages.delete(index)
    }
    const blob = new Blob(parts, { type: 'video/mp4' })
    if (blob.size === 0 || !(await inspectMp4(blob))?.fastStart) {
      throw new VideoProcessingError(K.videoProcessingFailed)
    }
    if (plan.rejectGrowth && blob.size > sourceSize) {
      throw new VideoProcessingError(K.videoProcessingNoSavings)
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
        (await outputVideo.getCodec()) !== 'avc' ||
        outputAudio.length !== (keepAudio ? audioTracks.length : 0) ||
        (await Promise.all(outputAudio.map((track) => track.getCodec()))).some(
          (codec) => codec !== 'aac'
        )
      ) {
        throw new Error('The MP4 result failed track validation. The original is unchanged.')
      }
      const width = await outputVideo.getDisplayWidth()
      const height = await outputVideo.getDisplayHeight()
      if (width !== dimensions.width || height !== dimensions.height) {
        throw new Error('The encoded video dimensions did not match the selected crop.')
      }
      if (Math.abs(duration - sourceDuration) > 0.25) {
        throw new Error('The cropped video duration changed unexpectedly.')
      }
      if (plan.cap) {
        const outputRates = await outputVideo.computeFrameRateMetrics({
          targetPacketCount: MAX_VIDEO_PACKETS + 1,
        })
        if (outputRates.probedPacketCount > 1 && outputRates.maxFrameRate > plan.cap * 1.001) {
          throw new VideoProcessingError(K.videoProcessingFailed)
        }
      }
      worker.postMessage({ id: message.id, type: 'complete', blob, width, height, duration, crop })
    } finally {
      outputInput.dispose()
    }
  } catch (error) {
    worker.postMessage({
      id: message?.id,
      type: 'error',
      key: error instanceof VideoProcessingError ? error.key : K.videoProcessingFailed,
      vars: error instanceof VideoProcessingError ? error.vars : undefined,
    })
  } finally {
    await conversion?.cancel().catch(() => undefined)
    input?.dispose()
  }
}
