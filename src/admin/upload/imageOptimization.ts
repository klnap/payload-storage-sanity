import { formatBytesForMessage } from '@/core/config/uploadMaxSize'
import { SANITY_STORAGE_I18N_KEYS as K, type SanityStorageI18nKey } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { ImagePreparationSkipped } from '@/core/processing/rasterValidation'
import {
  type ImageCrop,
  type RasterHeader,
  rasterHeader,
  renderRasterImage,
} from './physicalImageCrop'

const MAX_HEADER_BYTES = 2 * 1024 * 1024
const MAX_SOURCE_BYTES = 50 * 1024 * 1024
const MAX_PIXELS = 64_000_000
const MAX_OUTPUT_BYTES = 100_000_000

export async function readStoredImage(
  source: { url: string; filename: string; mimeType: string },
  signal: AbortSignal
): Promise<File> {
  const response = await fetch(source.url, {
    credentials: 'omit',
    redirect: 'error',
    signal,
  }).catch(() => {
    signal.throwIfAborted()
    throw new MediaError(K.imageSourceUnavailable)
  })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new MediaError(K.imageSourceUnavailable)
  }
  let size = 0
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength
        if (size > MAX_SOURCE_BYTES) throw new MediaError(K.imageCropFileLimit)
        controller.enqueue(chunk)
      },
    })
  )
  const blob = await new Response(body).blob()
  signal.throwIfAborted()
  return new File([blob], source.filename, { type: source.mimeType })
}

type PreparedImage = {
  file: File
  dimensions: { width: number; height: number }
  sourceDimensions: { width: number; height: number }
}

export type AutomaticImagePreparationResult =
  | { status: 'prepared'; image: PreparedImage }
  | { status: 'unchanged' }
  | { status: 'skipped'; reason: string }

export type ImageWorkerRequest = {
  source: File
  header: RasterHeader
  crop?: ImageCrop
  maxLongEdge: number
  maxOutputBytes: number
  maxPixels: number
  quality: number
}

type ImageWorkerResponse =
  | { result: PreparedImage }
  | { unavailable: true }
  | { skipped: string }
  | { error: string }

export async function planImagePreparation(source: File, maxLongEdge: number, crop?: ImageCrop) {
  const mime = source.type.toLowerCase()
  if (
    !crop &&
    (mime === 'image/svg+xml' ||
      ((!mime || mime === 'application/octet-stream') && /\.svg$/i.test(source.name)))
  )
    return
  let prefix = new Uint8Array(await source.slice(0, MAX_HEADER_BYTES).arrayBuffer())
  if (!crop && /^(GIF87a|GIF89a)$/.test(String.fromCharCode(...prefix.subarray(0, 6)))) return

  let header: RasterHeader
  try {
    try {
      header = rasterHeader(prefix)
    } catch (error) {
      // A JPEG may have enough APP segments to put the frame beyond the usual prefix.
      if (
        prefix[0] !== 0xff ||
        prefix[1] !== 0xd8 ||
        source.size <= prefix.length ||
        source.size > MAX_SOURCE_BYTES
      )
        throw error
      prefix = new Uint8Array(await source.arrayBuffer())
      header = rasterHeader(prefix)
    }
  } catch (error) {
    const bytes = String.fromCharCode(...prefix.subarray(0, 12))
    const knownRaster =
      (prefix[0] === 0xff && prefix[1] === 0xd8) ||
      bytes.startsWith('\x89PNG') ||
      (bytes.startsWith('RIFF') && bytes.endsWith('WEBP')) ||
      ['image/jpeg', 'image/png', 'image/apng', 'image/webp'].includes(mime) ||
      ((!mime || mime === 'application/octet-stream') &&
        /\.(?:jpe?g|a?png|webp)$/i.test(source.name))
    if (knownRaster) throw error
    if (!crop)
      throw new ImagePreparationSkipped('This image format is not supported for preparation.')
    throw new MediaError(K.imageCropUnsupportedFormat)
  }
  const declaredApng = mime === 'image/apng' && header.mimeType === 'image/png'
  if (mime && mime !== 'application/octet-stream' && mime !== header.mimeType && !declaredApng) {
    throw new Error('The image content does not match the selected file type.')
  }
  if (header.width <= 0 || header.height <= 0) throw new Error('The image has invalid dimensions.')
  if (!crop && Math.max(header.width, header.height) <= maxLongEdge) return
  if (declaredApng) {
    if (!crop) throw new ImagePreparationSkipped('Animated PNG cannot be resized safely.')
    throw new Error(
      'Animated PNG cannot be resized safely. Choose a smaller file or disable image preparation.'
    )
  }
  if (source.size > MAX_SOURCE_BYTES || header.width * header.height > MAX_PIXELS) {
    if (!crop) {
      throw new ImagePreparationSkipped(
        'The source exceeds the browser image preparation resource limits.'
      )
    }
    throw new Error(
      'Image preparation supports sources up to 50 MiB and 64 megapixels. Choose a smaller source.'
    )
  }
  return header
}

export async function prepareImageFile({
  source,
  crop,
  maxLongEdge,
  quality,
  maxOutputBytes,
  signal,
  onProcessing,
}: {
  source: File
  crop?: ImageCrop
  maxLongEdge: number
  quality?: number
  maxOutputBytes: number
  signal: AbortSignal
  onProcessing?: () => void
}): Promise<PreparedImage | undefined> {
  signal.throwIfAborted()
  const header = await planImagePreparation(source, maxLongEdge, crop)
  signal.throwIfAborted()
  if (!header) return
  const canvasQuality = quality === undefined ? 0.92 : quality / 100
  const limit = Math.min(maxOutputBytes, MAX_OUTPUT_BYTES)
  onProcessing?.()
  const prepareOnMainThread = async (): Promise<PreparedImage> => {
    signal.throwIfAborted()
    const rendered = await renderRasterImage(source, source.name, header.mimeType, {
      crop,
      signal,
      maxLongEdge,
      maxPixels: MAX_PIXELS,
      quality: canvasQuality,
    })
    if (rendered.file.size > limit) {
      throw new ImagePreparationSkipped(
        `The prepared image exceeds the ${formatBytesForMessage(limit)} preparation limit.`
      )
    }
    return rendered
  }
  if (typeof Worker === 'undefined') return prepareOnMainThread()
  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./imageOptimization.worker.js', import.meta.url), {
        type: 'module',
      })
    } catch {
      void prepareOnMainThread().then(resolve, reject)
      return
    }
    const cleanup = () => {
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    const fail = (error: unknown) => {
      cleanup()
      reject(error)
    }
    const abort = () => fail(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = () => {
      cleanup()
      void prepareOnMainThread().then((result) => {
        resolve(result)
      }, fail)
    }
    const outputFailure = (message: string) =>
      crop ? new Error(message) : new ImagePreparationSkipped(message)
    worker.onmessageerror = () => fail(outputFailure('The prepared image could not be read.'))
    worker.onmessage = ({ data }: MessageEvent<ImageWorkerResponse>) => {
      if ('unavailable' in data) {
        cleanup()
        void prepareOnMainThread().then(resolve, reject)
        return
      }
      if ('skipped' in data) {
        fail(outputFailure(data.skipped))
        return
      }
      if ('error' in data) {
        fail(new Error(data.error))
        return
      }
      const result = data.result
      if (
        !(result?.file instanceof File) ||
        result.file.size <= 0 ||
        result.file.type !== header.mimeType
      ) {
        fail(outputFailure('Image preparation returned an invalid file.'))
        return
      }
      if (result.file.size > limit) {
        fail(
          outputFailure(
            `The prepared image exceeds the ${formatBytesForMessage(limit)} upload limit.`
          )
        )
        return
      }
      cleanup()
      resolve(result)
    }
    try {
      worker.postMessage({
        source,
        crop,
        header,
        maxLongEdge,
        maxOutputBytes: limit,
        maxPixels: MAX_PIXELS,
        quality: canvasQuality,
      } satisfies ImageWorkerRequest)
    } catch (error) {
      fail(error)
    }
  })
}

/** Optional preparation can retain the original within the effective upload limit. */
export async function prepareImageForUpload({
  source,
  maxLongEdge,
  quality,
  maxOutputBytes,
  signal,
  onProcessing,
  translate,
}: {
  source: File
  maxLongEdge: number
  quality?: number
  maxOutputBytes: number
  signal: AbortSignal
  onProcessing?: () => void
  translate?: (key: SanityStorageI18nKey, vars?: Record<string, string>) => string
}): Promise<AutomaticImagePreparationResult> {
  try {
    const image = await prepareImageFile({
      source,
      maxLongEdge,
      quality,
      maxOutputBytes,
      signal,
      onProcessing,
    })
    return image ? { status: 'prepared', image } : { status: 'unchanged' }
  } catch (error) {
    const unsupportedCapability =
      error instanceof MediaError &&
      (error.key === K.imageCropUnsupportedBrowser ||
        error.key === K.imageCropUnsupportedEncoder ||
        error.key === K.imageCropEncodingFailed ||
        error.key === K.imageCropPreparationFailed)
    if (!(error instanceof ImagePreparationSkipped) && !unsupportedCapability) throw error
    signal.throwIfAborted()
    if (source.size > maxOutputBytes) {
      const vars = {
        kindLabel: translate?.(K.uploadKindImage) ?? 'Image',
        actualSize: formatBytesForMessage(source.size),
        limitSize: formatBytesForMessage(maxOutputBytes),
      }
      throw new MediaError(
        K.uploadMaxSizeExceeded,
        vars,
        translate?.(K.uploadMaxSizeExceeded, vars)
      )
    }
    return {
      status: 'skipped',
      reason: error instanceof Error ? error.message : 'Image preparation is unsupported.',
    }
  }
}
