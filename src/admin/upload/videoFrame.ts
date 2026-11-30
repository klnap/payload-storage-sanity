const VIDEO_FRAME_TOLERANCE_SECONDS = 0.15

export function drawVideoFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  maxEdge = Math.max(video.videoWidth, video.videoHeight)
): void {
  const { videoWidth, videoHeight } = video
  if (videoWidth === 0 || videoHeight === 0) {
    throw new Error('No decoded video frame is available.')
  }
  const scale = Math.min(1, maxEdge / Math.max(videoWidth, videoHeight))
  const width = Math.max(1, Math.round(videoWidth * scale))
  const height = Math.max(1, Math.round(videoHeight * scale))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser cannot draw the selected frame.')
  context.drawImage(video, 0, 0, width, height)
}

export async function capturePoster(video: HTMLVideoElement, maxEdge?: number): Promise<Blob> {
  const canvas = document.createElement('canvas')
  drawVideoFrame(video, canvas, maxEdge)
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92)
  )
  if (!blob) throw new Error('This browser could not export the selected frame.')
  return blob
}

async function readLocalVideo<T>(
  file: File,
  readyEvent: 'loadedmetadata' | 'loadeddata',
  read: (video: HTMLVideoElement) => T | Promise<T>
): Promise<T> {
  const video = document.createElement('video')
  const url = URL.createObjectURL(file)
  video.preload = readyEvent === 'loadeddata' ? 'auto' : 'metadata'
  video.muted = true
  video.playsInline = true

  try {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timeout)
        video.removeEventListener(readyEvent, onFrame)
        video.removeEventListener('error', onError)
      }
      const onFrame = () => {
        cleanup()
        resolve()
      }
      const onError = () => {
        cleanup()
        reject(new Error('Could not read the video preview.'))
      }
      const timeout = setTimeout(onError, 10_000)
      video.addEventListener(readyEvent, onFrame)
      video.addEventListener('error', onError)
      video.src = url
    })
    return await read(video)
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

export function captureFirstVideoFrame(file: File): Promise<Blob> {
  return readLocalVideo(file, 'loadeddata', (video) => capturePoster(video, 1280))
}

export function readLocalVideoMetadata(file: File) {
  return readLocalVideo(file, 'loadedmetadata', (video) => ({
    width: video.videoWidth || null,
    height: video.videoHeight || null,
  }))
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
