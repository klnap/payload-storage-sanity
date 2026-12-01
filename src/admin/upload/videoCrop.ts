export type { VideoCropRect } from './videoCropGeometry'

import type { VideoCropRect } from './videoCropGeometry'

export { normalizeVideoCrop } from './videoCropGeometry'

export type VideoCropProgress = { progress: number; processedTime: number }

type CropRequest = {
  source: File | { url: string }
  crop: VideoCropRect
  filename?: string
  compress?: boolean
  maxOutputBytes?: number
  onProgress?: (progress: VideoCropProgress) => void
  signal?: AbortSignal
}

type WorkerResponse =
  | { id: number; type: 'progress'; progress: number; processedTime: number }
  | {
      id: number
      type: 'complete'
      blob: Blob
      width: number
      height: number
      duration: number
      crop: VideoCropRect
    }
  | { id: number; type: 'error'; message: string }

export function cropVideoFile({
  source,
  crop,
  filename,
  compress,
  maxOutputBytes,
  onProgress,
  signal,
}: CropRequest): Promise<{
  file: File
  width: number
  height: number
  duration: number
  crop: VideoCropRect
}> {
  if (typeof Worker === 'undefined') {
    return Promise.reject(new Error('This browser does not support isolated video processing.'))
  }
  if (signal?.aborted)
    return Promise.reject(new DOMException('Processing cancelled.', 'AbortError'))

  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./videoCrop.worker.js', import.meta.url), { type: 'module' })
    const id = 1
    let settled = false
    const cleanup = () => {
      signal?.removeEventListener('abort', abort)
      worker.terminate()
    }
    const finish = (
      error?: Error,
      result?: {
        file: File
        width: number
        height: number
        duration: number
        crop: VideoCropRect
      }
    ) => {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else if (result) resolve(result)
      else reject(new Error('Video processing returned no result.'))
    }
    const abort = () => finish(new DOMException('Processing cancelled.', 'AbortError'))
    signal?.addEventListener('abort', abort, { once: true })
    worker.onerror = (event) =>
      finish(new Error(event.message || 'Video processing worker failed.'))
    worker.onmessageerror = () =>
      finish(new Error('Video processing returned data the browser could not deserialize.'))
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data
      if (!message || message.id !== id) return
      if (message.type === 'progress') {
        if (!Number.isFinite(message.progress) || !Number.isFinite(message.processedTime)) return
        onProgress?.({
          progress: Math.max(0, Math.min(1, message.progress)),
          processedTime: message.processedTime,
        })
      } else if (message.type === 'error') {
        finish(new Error(message.message))
      } else {
        if (
          !(message.blob instanceof Blob) ||
          message.blob.size <= 0 ||
          !Number.isSafeInteger(message.width) ||
          !Number.isSafeInteger(message.height) ||
          message.width <= 0 ||
          message.height <= 0 ||
          !Number.isFinite(message.duration) ||
          message.duration <= 0
        ) {
          finish(new Error('Video processing returned invalid output metadata.'))
          return
        }
        const originalName = filename ?? ('name' in source ? source.name : 'video')
        const outputName = /\.mp4$/i.test(originalName)
          ? originalName
          : `${originalName.replace(/\.[^.]+$/, '') || 'video'}.mp4`
        finish(undefined, {
          file: new File([message.blob], outputName, { type: 'video/mp4' }),
          width: message.width,
          height: message.height,
          duration: message.duration,
          crop: message.crop,
        })
      }
    }
    if (
      ![crop.left, crop.top, crop.width, crop.height].every(Number.isFinite) ||
      crop.width <= 0 ||
      crop.height <= 0
    ) {
      finish(new Error('The selected video crop is invalid.'))
      return
    }
    try {
      worker.postMessage({
        id,
        source: 'url' in source ? { type: 'url', url: source.url } : { type: 'file', file: source },
        crop,
        compress,
        maxOutputBytes,
      })
    } catch (cause) {
      finish(cause instanceof Error ? cause : new Error('Could not start video processing.'))
    }
  })
}
