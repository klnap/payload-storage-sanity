import {
  ALL_FORMATS,
  AppendOnlyStreamTarget,
  BlobSource,
  Conversion,
  canEncodeAudio,
  canEncodeVideo,
  Input,
  InputAudioTrack,
  Mp4OutputFormat,
  Output,
  Quality,
  UrlSource,
} from 'mediabunny'
import { isVideoSourcePath } from '@/core/endpointPaths'
import {
  VIDEO_COMPRESSION_MAX_BYTES,
  videoCompressionBitrate,
  videoCompressionDimensions,
} from './videoCompression'
import { normalizeVideoCrop } from './videoCropGeometry'

const MAX_SOURCE_BYTES = 1024 * 1024 * 1024

type RequestMessage = {
  id: number
  source: { type: 'file'; file: File } | { type: 'url'; url: string }
  crop: { left: number; top: number; width: number; height: number }
  compress?: boolean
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

async function process(message: RequestMessage): Promise<void> {
  let input: Input | undefined
  let conversion: Conversion | undefined
  try {
    if (!message?.source) throw new Error('A video source is required.')
    let source: BlobSource | UrlSource
    if (message.source.type === 'file' && message.source.file instanceof File) {
      source = new BlobSource(message.source.file)
    } else if (message.source.type === 'url') {
      const url = new URL(message.source.url)
      const sameOriginVideoRoute =
        url.origin === self.location.origin && isVideoSourcePath(url.pathname)
      if ((url.protocol !== 'https:' && !sameOriginVideoRoute) || url.username || url.password) {
        throw new Error('Only HTTPS video sources or the local video route can be processed.')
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
            throw new Error(
              'Could not read the source video. Check your connection and video access.'
            )
          }
        },
      })
    } else {
      throw new Error('A video file is required.')
    }
    const maxOutputBytes = Math.min(
      message.compress ? VIDEO_COMPRESSION_MAX_BYTES : 128 * 1024 * 1024,
      Number.isFinite(message.maxOutputBytes) && Number(message.maxOutputBytes) > 0
        ? Number(message.maxOutputBytes)
        : 128 * 1024 * 1024
    )
    const sourceSize = await source.getSizeOrNull()
    if (sourceSize !== null && sourceSize > MAX_SOURCE_BYTES) {
      throw new Error('Video cropping is limited to source files of 1 GiB or less.')
    }
    input = new Input({ source, formats: ALL_FORMATS })
    const [videoTracks, audioTracks] = await Promise.all([
      input.getVideoTracks(),
      input.getAudioTracks(),
    ])
    if (videoTracks.length !== 1) {
      throw new Error('Video cropping requires exactly one video track. The original is unchanged.')
    }
    const videoTrack = videoTracks[0]
    const [sourceWidth, sourceHeight, codedWidth, codedHeight] = await Promise.all([
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      videoTrack.getCodedWidth(),
      videoTrack.getCodedHeight(),
    ])
    const crop = normalizeVideoCrop(message.crop, sourceWidth, sourceHeight)
    if (codedWidth * codedHeight > 9_000_000)
      throw new Error('Video cropping supports source videos up to approximately 4K resolution.')
    if (!(await videoTrack.canDecode()))
      throw new Error('The browser could not decode the video track. The original is unchanged.')

    const sourceDuration = await input.computeDuration()
    if (!Number.isFinite(sourceDuration) || sourceDuration <= 0 || sourceDuration > 30 * 60) {
      throw new Error('Video cropping supports source videos up to 30 minutes long.')
    }

    const dimensions = message.compress
      ? videoCompressionDimensions(crop.width, crop.height)
      : { width: crop.width, height: crop.height }
    let bitrate = Math.max(1_000_000, dimensions.width * dimensions.height * 2)
    if (message.compress) {
      const audioStats = await Promise.all(audioTracks.map((track) => track.computePacketStats(50)))
      const audioBitrate = audioStats.reduce(
        (total, stats) => total + Math.max(192_000, stats.averageBitrate * 1.1),
        0
      )
      bitrate = videoCompressionBitrate(dimensions, maxOutputBytes, sourceDuration, audioBitrate)
      if (!Number.isFinite(bitrate) || bitrate < 250_000)
        throw new Error(
          'The video cannot fit the size target at usable quality. Keep the original or shorten the video.'
        )
    }
    const quality = new Quality({ bitrate })
    if (!(await canEncodeVideo('avc', { ...dimensions, quality }))) {
      throw new Error('This browser cannot encode the selected crop as H.264.')
    }
    let aacFallback: Promise<void> | undefined
    for (const audioTrack of audioTracks) {
      if ((await audioTrack.getCodec()) === 'aac') continue
      const [numberOfChannels, sampleRate, decodable] = await Promise.all([
        audioTrack.getNumberOfChannels(),
        audioTrack.getSampleRate(),
        audioTrack.canDecode(),
      ])
      const config = { numberOfChannels, sampleRate }
      if (!decodable)
        throw new Error(
          'This browser cannot decode or preserve the source audio. The original is unchanged.'
        )
      if (!(await canEncodeAudio('aac', config))) {
        aacFallback ??= import('@mediabunny/aac-encoder').then(({ registerAacEncoder }) =>
          registerAacEncoder()
        )
        await aacFallback.catch(() => {
          throw new Error(
            'This browser cannot decode or preserve the source audio. The original is unchanged.'
          )
        })
        if (await canEncodeAudio('aac', config)) continue
        throw new Error(
          'AAC encoding is unavailable for this audio track. The original is unchanged.'
        )
      }
    }

    const parts: Blob[] = []
    let size = 0
    let tooLarge = false
    const target = new AppendOnlyStreamTarget(
      new WritableStream({
        write(chunk) {
          size += chunk.byteLength
          if (size > maxOutputBytes) {
            tooLarge = true
            throw new RangeError('Video processing output exceeds the size limit.')
          }
          const bytes =
            chunk.buffer instanceof ArrayBuffer
              ? new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
              : chunk.slice()
          parts.push(new Blob([bytes]))
        },
      })
    )
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'fragmented' }),
      target,
    })
    conversion = await Conversion.init({
      input,
      output,
      tracks: 'all',
      video: (track) =>
        track === videoTrack
          ? {
              crop,
              ...dimensions,
              fit: message.compress ? 'contain' : 'fill',
              forceTranscode: true,
              codec: 'avc',
              quality,
              allowTransformationMetadata: false,
            }
          : { discard: true },
      audio: audioTracks.length ? { codec: 'aac', forceTranscode: false } : undefined,
      showWarnings: false,
    })
    if (!conversion.isValid || !conversion.utilizedTracks.includes(videoTrack)) {
      throw new Error('This video cannot be safely converted to the supported MP4 format.')
    }
    if (
      conversion.discardedTracks.some((item) => item.track instanceof InputAudioTrack) ||
      (audioTracks.length > 0 &&
        !conversion.utilizedTracks.some((track) => track instanceof InputAudioTrack))
    ) {
      throw new Error(
        'The source audio cannot be preserved by this browser. The original is unchanged.'
      )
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
      throw new Error(
        `The video exceeds the processing limit of ${maxOutputBytes.toLocaleString()} bytes. Keep the original or shorten the video.`
      )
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
      if (!outputVideo || outputAudio.length !== audioTracks.length) {
        throw new Error('The MP4 result failed track validation. The original is unchanged.')
      }
      const width = await outputVideo.getDisplayWidth()
      const height = await outputVideo.getDisplayHeight()
      if (width !== dimensions.width || height !== dimensions.height) {
        throw new Error('The encoded video dimensions did not match the selected crop.')
      }
      if (Math.abs(duration - sourceDuration) > Math.max(0.25, 1 / 24)) {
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
      message:
        error instanceof Error
          ? error.message
          : 'Video processing failed. The original is unchanged.',
    })
  } finally {
    await conversion?.cancel().catch(() => undefined)
    input?.dispose()
  }
}
