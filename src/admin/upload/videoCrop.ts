export type { VideoCropRect } from './videoCropGeometry'

import type { ResolvedVideoOptimization } from '@/core/config/assetOptimization'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type { VideoCropRect } from './videoCropGeometry'

export { normalizeVideoCrop } from './videoCropGeometry'

type VideoCropProgress = { progress: number; processedTime: number }

type CropRequest = {
  source: File | { url: string }
  crop?: VideoCropRect
  filename?: string
  optimization?: Exclude<ResolvedVideoOptimization, false>
  maxOutputBytes?: number
  onProgress?: (progress: VideoCropProgress) => void
  signal?: AbortSignal
}

type WorkerResponse =
  | { id: number; type: 'unchanged'; size: number | null }
  | { id: number; type: 'progress'; progress: number; processedTime: number }
  | {
      id: number
      type: 'complete'
      blob: Blob
      width: number
      height: number
      duration: number
      crop?: VideoCropRect
      omittedTimecode?: boolean
    }
  | { id: number; type: 'error'; key: MediaError['key']; vars?: Record<string, string> }

export type VideoProcessingResult =
  | {
      file: File
      width: number
      height: number
      duration: number
      crop?: VideoCropRect
      omittedTimecode?: boolean
    }
  | { file?: undefined; size: number | null }

export function cropVideoFile({
  source,
  crop,
  filename,
  optimization,
  maxOutputBytes,
  onProgress,
  signal,
}: CropRequest): Promise<VideoProcessingResult> {
  if (signal?.aborted)
    return Promise.reject(new DOMException('Processing cancelled.', 'AbortError'))
  if (typeof Worker === 'undefined') {
    return Promise.reject(new MediaError(K.videoCropWorkerUnavailable))
  }

  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./videoCrop.worker.js', import.meta.url), { type: 'module' })
    } catch (error) {
      reject(
        error instanceof DOMException && ['SecurityError', 'NotSupportedError'].includes(error.name)
          ? new MediaError(K.videoCropWorkerUnavailable)
          : error
      )
      return
    }
    const id = 1
    let settled = false
    const cleanup = () => {
      signal?.removeEventListener('abort', abort)
      worker.terminate()
    }
    const finish = (error?: Error, result?: VideoProcessingResult) => {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else if (result) resolve(result)
      else reject(new MediaError(K.videoCropMissingResult))
    }
    const abort = () => finish(new DOMException('Processing cancelled.', 'AbortError'))
    signal?.addEventListener('abort', abort, { once: true })
    worker.onerror = () => finish(new MediaError(K.videoCropWorkerFailed))
    worker.onmessageerror = () => finish(new MediaError(K.videoCropInvalidWorkerMessage))
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data
      if (!message || message.id !== id) return
      if (message.type === 'progress') {
        if (!Number.isFinite(message.progress) || !Number.isFinite(message.processedTime)) return
        onProgress?.({
          progress: Math.max(0, Math.min(1, message.progress)),
          processedTime: message.processedTime,
        })
      } else if (message.type === 'unchanged') {
        finish(undefined, { size: message.size })
      } else if (message.type === 'error') {
        finish(new MediaError(message.key ?? K.videoCropWorkerFailed, message.vars))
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
          finish(new MediaError(K.videoCropInvalidOutputMetadata))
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
          omittedTimecode: message.omittedTimecode === true,
        })
      }
    }
    if (
      crop &&
      (![crop.left, crop.top, crop.width, crop.height].every(Number.isFinite) ||
        crop.width <= 0 ||
        crop.height <= 0)
    ) {
      finish(new MediaError(K.videoCropInvalidRegion))
      return
    }
    try {
      worker.postMessage({
        id,
        source: 'url' in source ? { type: 'url', url: source.url } : { type: 'file', file: source },
        crop,
        optimization,
        maxOutputBytes,
      })
    } catch (cause) {
      finish(cause instanceof Error ? cause : new MediaError(K.videoCropStartFailed))
    }
  })
}
