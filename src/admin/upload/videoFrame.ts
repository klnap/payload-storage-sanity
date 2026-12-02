import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '../mediaError'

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

export async function capturePoster(video: HTMLVideoElement, maxEdge?: number): Promise<Blob> {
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

async function readLocalVideo<T>(
  file: File,
  readyEvent: 'loadedmetadata' | 'loadeddata',
  read: (video: HTMLVideoElement) => T | Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  const video = document.createElement('video')
  const url = URL.createObjectURL(file)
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
    return await read(video)
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

export function captureFirstVideoFrame(file: File) {
  return readLocalVideo(file, 'loadeddata', async (video) => ({
    frame: await capturePoster(video, 1280),
    dimensions: { width: video.videoWidth, height: video.videoHeight },
  }))
}

export function captureVideoFrameAt(file: File, timestamp: number, signal: AbortSignal) {
  return readLocalVideo(
    file,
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
      return capturePoster(video, 1280)
    },
    signal
  )
}

export function readLocalVideoMetadata(file: File) {
  return readLocalVideo(file, 'loadedmetadata', ({ videoWidth: width, videoHeight: height }) =>
    width > 0 && height > 0 ? { width, height } : undefined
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

export function frameCaptureMatches(
  capturedGeneration: number,
  currentGeneration: number,
  capturedSource: string,
  currentSource: string
): boolean {
  return capturedGeneration === currentGeneration && capturedSource === currentSource
}

export function frameReadyForSource(
  readySource: string | undefined,
  currentSource: string
): boolean {
  return readySource !== undefined && readySource === currentSource
}

export function isCurrentVideoEvent(
  eventVideo: unknown,
  activeVideo: unknown,
  eventSource: string,
  currentSource: string
): boolean {
  return eventVideo === activeVideo && eventSource === currentSource
}
