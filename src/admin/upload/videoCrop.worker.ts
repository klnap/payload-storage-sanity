import {
  ALL_FORMATS,
  AppendOnlyStreamTarget,
  BlobSource,
  Conversion,
  canEncodeAudio,
  canEncodeVideo,
  Input,
  InputAudioTrack,
  MP4,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
  UrlSource,
} from 'mediabunny'
import { formatBytesForMessage } from '@/core/config/uploadMaxSize'
import { isVideoSourcePath } from '@/core/endpointPaths'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { normalizeVideoCrop } from './videoCropGeometry'
import {
  fitsVideoPreset,
  hasMp4FastStart,
  type VideoOptimization,
  VideoProcessingError,
  videoPresetDimensions,
} from './videoOptimization'

const MAX_SOURCE_BYTES = 1024 * 1024 * 1024

type RequestMessage = {
  id: number
  source: { type: 'file'; file: File } | { type: 'url'; url: string }
  crop?: { left: number; top: number; width: number; height: number }
  optimization?: VideoOptimization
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

const PREFIX_BYTES = 256 * 1024
const PAGE_BYTES = 2 * 1024 * 1024
const MAX_OUTPUT_BYTES = 128 * 1024 * 1024

async function readMp4Prefix(source: RequestMessage['source']) {
  if (source.type === 'file') {
    return new Uint8Array(await source.file.slice(0, PREFIX_BYTES).arrayBuffer())
  }
  try {
    const response = await fetch(source.url, {
      headers: { Range: `bytes=0-${PREFIX_BYTES - 1}` },
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok || !response.body) return new Uint8Array()
    const reader = response.body.getReader()
    const prefix = new Uint8Array(PREFIX_BYTES)
    let offset = 0
    try {
      while (offset < prefix.length) {
        const { done, value } = await reader.read()
        if (done) break
        const part = value.subarray(0, prefix.length - offset)
        prefix.set(part, offset)
        offset += part.length
      }
      return prefix.subarray(0, offset)
    } finally {
      void reader.cancel().catch(() => undefined)
    }
  } catch {
    // When the header cannot be confirmed, let the existing input perform a remux.
    return new Uint8Array()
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
    const { preset, removeAudio } = message.optimization ?? { removeAudio: false }
    const sourceSize = await source.getSizeOrNull()
    if (sourceSize !== null && sourceSize > MAX_SOURCE_BYTES) {
      throw new VideoProcessingError(K.videoProcessingInput)
    }
    input = new Input({ source, formats: ALL_FORMATS })
    const [videoTracks, audioTracks] = await Promise.all([
      input.getVideoTracks(),
      input.getAudioTracks(),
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
    const retainedTracks = [videoTrack, ...(removeAudio ? [] : audioTracks)]
    const [sourceStart, sourceEnd] = await Promise.all([
      input.getFirstTimestamp(retainedTracks),
      input.computeDuration(retainedTracks),
    ])
    const sourceDuration = sourceEnd - Math.max(0, sourceStart)
    if (!Number.isFinite(sourceDuration) || sourceDuration <= 0 || sourceDuration > 30 * 60) {
      throw new VideoProcessingError(K.videoProcessingInput)
    }

    const [videoCodec, audioCodecs, stats, rates] = await Promise.all([
      videoTrack.getCodec(),
      Promise.all(audioTracks.map((track) => track.getCodec())),
      preset && videoTrack.computePacketStats(),
      preset && videoTrack.computeFrameRateMetrics({ targetPacketCount: Infinity }),
    ])
    const frameRate =
      preset && rates && rates.probedPacketCount > 1 && rates.maxFrameRate > preset.maxFps * 1.001
        ? preset.maxFps
        : undefined
    const resize =
      preset && videoPresetDimensions(cropped.width, cropped.height, preset.maxResolution)
    const transcode = Boolean(
      crop ||
        videoCodec !== 'avc' ||
        frameRate ||
        (preset && stats && stats.averageBitrate > preset.videoBitrate) ||
        (preset && !fitsVideoPreset(cropped.width, cropped.height, preset.maxResolution))
    )
    const keepAudio = !removeAudio
    const passAudio = !keepAudio || audioCodecs.every((codec) => codec === 'aac')
    if (
      preset &&
      !transcode &&
      passAudio &&
      (!removeAudio || audioTracks.length === 0) &&
      (await input.getFormat()) === MP4 &&
      hasMp4FastStart(await readMp4Prefix(message.source))
    ) {
      if (message.source.type === 'file' && message.source.file.size > maxOutputBytes) {
        throw new VideoProcessingError(K.videoProcessingSize, {
          size: formatBytesForMessage(maxOutputBytes),
        })
      }
      worker.postMessage({ id: message.id, type: 'unchanged', size: sourceSize })
      return
    }

    const dimensions = transcode
      ? (resize ?? cropped)
      : { width: sourceWidth, height: sourceHeight }
    const quality = new Quality({
      bitrate:
        preset?.videoBitrate ?? Math.max(1_000_000, dimensions.width * dimensions.height * 2),
    })
    if (transcode) {
      if (
        dimensions.width < 2 ||
        dimensions.height < 2 ||
        codedWidth * codedHeight > 9_000_000 ||
        dimensions.width * dimensions.height > 9_000_000
      ) {
        throw new VideoProcessingError(K.videoProcessingInput)
      }
      if (!(await videoTrack.canDecode())) throw new VideoProcessingError(K.videoProcessingCodec)
      if (!(await canEncodeVideo('avc', { ...dimensions, quality, frameRate }))) {
        throw new VideoProcessingError(K.videoProcessingCodec)
      }
    }
    let aacFallback: Promise<void> | undefined
    for (const audioTrack of keepAudio ? audioTracks : []) {
      if ((await audioTrack.getCodec()) === 'aac') continue
      const [numberOfChannels, sampleRate, decodable] = await Promise.all([
        audioTrack.getNumberOfChannels(),
        audioTrack.getSampleRate(),
        audioTrack.canDecode(),
      ])
      const config = { numberOfChannels, sampleRate }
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
    const target = preset
      ? new StreamTarget(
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
      : new AppendOnlyStreamTarget(
          new WritableStream({
            write(chunk) {
              checkSize(size + chunk.byteLength)
              const bytes =
                chunk.buffer instanceof ArrayBuffer
                  ? new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
                  : chunk.slice()
              parts.push(new Blob([bytes]))
            },
          })
        )
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: preset ? 'reserve' : 'fragmented' }),
      target,
    })
    conversion = await Conversion.init({
      input,
      output,
      tracks: 'all',
      video: transcode
        ? {
            crop,
            ...dimensions,
            fit: preset ? 'contain' : 'fill',
            frameRate,
            forceTranscode: true,
            codec: 'avc',
            quality,
            allowTransformationMetadata: false,
          }
        : { codec: 'avc' },
      audio: keepAudio ? { codec: 'aac', forceTranscode: false } : { discard: true },
      showWarnings: false,
    })
    if (!conversion.isValid || !conversion.utilizedTracks.includes(videoTrack)) {
      throw new Error('This video cannot be safely converted to the supported MP4 format.')
    }
    if (
      keepAudio &&
      (conversion.discardedTracks.some((item) => item.track instanceof InputAudioTrack) ||
        (audioTracks.length > 0 &&
          !conversion.utilizedTracks.some((track) => track instanceof InputAudioTrack)))
    ) {
      throw new VideoProcessingError(K.videoProcessingAudio)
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
    for (let offset = 0; preset && offset < size; offset += PAGE_BYTES) {
      const index = offset / PAGE_BYTES
      const length = Math.min(PAGE_BYTES, size - offset)
      parts.push(new Blob([pages.get(index)?.subarray(0, length) ?? new Uint8Array(length)]))
      pages.delete(index)
    }
    const blob = new Blob(parts, { type: 'video/mp4' })
    if (blob.size === 0) throw new Error('The video processor produced no output.')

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
      if (!outputVideo || outputAudio.length !== (keepAudio ? audioTracks.length : 0)) {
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
