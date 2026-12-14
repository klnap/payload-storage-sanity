import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'

const VIDEO_FRAME_TOLERANCE_SECONDS = 0.15

export function drawVideoFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  maxEdge = Math.max(video.videoWidth, video.videoHeight)
): void {
  const { videoWidth, videoHeight } = video
  if (videoWidth === 0 || videoHeight === 0) {
    throw new MediaError(K.videoFrameUnavailable)
  }
  const scale = Math.min(1, maxEdge / Math.max(videoWidth, videoHeight))
  const width = Math.max(1, Math.round(videoWidth * scale))
  const height = Math.max(1, Math.round(videoHeight * scale))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new MediaError(K.videoFrameDrawFailed)
  context.drawImage(video, 0, 0, width, height)
}

async function capturePoster(video: HTMLVideoElement, maxEdge?: number): Promise<Blob> {
  const canvas = document.createElement('canvas')
  drawVideoFrame(video, canvas, maxEdge)
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92)
  )
  if (!blob) throw new MediaError(K.videoFrameExportFailed)
  return blob
}

function waitForVideo(
  video: HTMLVideoElement,
  event: 'loadedmetadata' | 'loadeddata' | 'seeked',
  start: () => void,
  signal?: AbortSignal
): Promise<void> {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const finish = (error?: unknown) => {
      clearTimeout(timeout)
      video.removeEventListener(event, onReady)
      video.removeEventListener('error', onError)
      signal?.removeEventListener('abort', onAbort)
      if (error) reject(error)
      else resolve()
    }
    const onReady = () => finish()
    const onError = () => finish(new MediaError(K.videoFrameReadFailed))
    const onAbort = () => finish(signal?.reason)
    const timeout = setTimeout(onError, 10_000)
    video.addEventListener(event, onReady)
    video.addEventListener('error', onError)
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      start()
    } catch (error) {
      finish(error)
    }
  })
}

async function readVideo<T>(
  source: File | string,
  readyEvent: 'loadedmetadata' | 'loadeddata',
  read: (video: HTMLVideoElement) => T | Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  const video = document.createElement('video')
  const url = typeof source === 'string' ? source : URL.createObjectURL(source)
  if (typeof source === 'string') video.crossOrigin = 'anonymous'
  video.preload = readyEvent === 'loadeddata' ? 'auto' : 'metadata'
  video.muted = true
  video.playsInline = true

  try {
    await waitForVideo(
      video,
      readyEvent,
      () => {
        video.src = url
      },
      signal
    )
    signal?.throwIfAborted()
    const result = await read(video)
    signal?.throwIfAborted()
    return result
  } finally {
    video.removeAttribute('src')
    video.load()
    if (typeof source !== 'string') URL.revokeObjectURL(url)
  }
}

export function captureFirstVideoFrame(file: File, signal?: AbortSignal) {
  return readVideo(
    file,
    'loadeddata',
    async (video) => ({
      frame: await capturePoster(video, 1280),
      dimensions: { width: video.videoWidth, height: video.videoHeight },
    }),
    signal
  )
}

export function captureVideoFrameAt(source: File | string, timestamp: number, signal: AbortSignal) {
  return readVideo(
    source,
    'loadeddata',
    async (video) => {
      if (Math.abs(video.currentTime - timestamp) > 0.001) {
        await waitForVideo(
          video,
          'seeked',
          () => {
            video.currentTime = timestamp
          },
          signal
        )
      }
      signal.throwIfAborted()
      if (video.readyState < 2 || !decodedFrameMatches(timestamp, video.currentTime)) {
        throw new MediaError(K.uploadVideoFrameMismatch)
      }
      return capturePoster(video, 1280)
    },
    signal
  )
}

export function decodedFrameMatches(
  target: number,
  currentTime: number,
  mediaTime = currentTime
): boolean {
  return (
    Number.isFinite(target) &&
    Number.isFinite(currentTime) &&
    Number.isFinite(mediaTime) &&
    Math.abs(currentTime - target) <= VIDEO_FRAME_TOLERANCE_SECONDS &&
    Math.abs(mediaTime - target) <= VIDEO_FRAME_TOLERANCE_SECONDS
  )
}
