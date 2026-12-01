import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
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
import { normalizeVideoCrop } from './videoCropGeometry'

type RequestMessage = {
  id: number
  source: { type: 'file'; file: File } | { type: 'url'; url: string }
  crop: { left: number; top: number; width: number; height: number }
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
      if (message.source.file.size > 1024 * 1024 * 1024) {
        throw new Error('Video cropping is limited to source files of 1 GiB or less.')
      }
      source = new BlobSource(message.source.file)
    } else if (message.source.type === 'url') {
      const url = new URL(message.source.url)
      const sameOriginVideoRoute =
        url.origin === self.location.origin && isVideoSourcePath(url.pathname)
      if ((url.protocol !== 'https:' && !sameOriginVideoRoute) || url.username || url.password) {
        throw new Error('Only HTTPS video sources or the local video route can be processed.')
      }
      source = new UrlSource(url, { maxCacheSize: 32 * 1024 * 1024, parallelism: 2 })
    } else {
      throw new Error('A video file is required.')
    }
    const maxOutputBytes = Math.min(
      128 * 1024 * 1024,
      Number.isFinite(message.maxOutputBytes) && Number(message.maxOutputBytes) > 0
        ? Number(message.maxOutputBytes)
        : 128 * 1024 * 1024
    )
    input = new Input({ source, formats: ALL_FORMATS })
    const [videoTracks, audioTracks] = await Promise.all([
      input.getVideoTracks(),
      input.getAudioTracks(),
    ])
    if (videoTracks.length !== 1) {
      throw new Error('Video cropping requires exactly one video track. The original is unchanged.')
    }
    const sourceDuration = await input.computeDuration()
    if (!Number.isFinite(sourceDuration) || sourceDuration <= 0 || sourceDuration > 30 * 60) {
      throw new Error('Video cropping supports source videos up to 30 minutes long.')
    }
    const videoTrack = videoTracks[0]
    const sourceWidth = await videoTrack.getDisplayWidth()
    const sourceHeight = await videoTrack.getDisplayHeight()
    const crop = normalizeVideoCrop(message.crop, sourceWidth, sourceHeight)

    const quality = new Quality({ bitrate: Math.max(1_000_000, crop.width * crop.height * 2) })
    if (!(await canEncodeVideo('avc', { width: crop.width, height: crop.height, quality }))) {
      throw new Error('This browser cannot encode the selected crop as H.264.')
    }
    for (const audioTrack of audioTracks) {
      if (audioTrack.codec !== 'aac' && !(await canEncodeAudio('aac'))) {
        throw new Error('This browser cannot preserve the source audio in an MP4 crop.')
      }
    }

    const target = new BufferTarget()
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
              width: crop.width,
              height: crop.height,
              fit: 'fill',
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

    let tooLarge = false
    target.on('write', ({ end }) => {
      if (end > maxOutputBytes && !tooLarge) {
        tooLarge = true
        void conversion?.cancel()
      }
    })
    conversion.onProgress = (progress, processedTime) => {
      worker.postMessage({ id: message.id, type: 'progress', progress, processedTime })
    }
    await conversion.execute()
    if (tooLarge) throw new Error('The cropped video exceeds the 128 MiB processing limit.')
    const bytes = target.buffer
    if (!bytes || bytes.byteLength === 0) throw new Error('The video processor produced no output.')

    const outputInput = new Input({
      source: new BlobSource(new Blob([bytes], { type: 'video/mp4' })),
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
      if (width !== crop.width || height !== crop.height) {
        throw new Error('The encoded video dimensions did not match the selected crop.')
      }
      if (Math.abs(duration - sourceDuration) > Math.max(0.25, 1 / 24)) {
        throw new Error('The cropped video duration changed unexpectedly.')
      }
      worker.postMessage(
        { id: message.id, type: 'complete', bytes, width, height, duration, crop },
        [bytes]
      )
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
