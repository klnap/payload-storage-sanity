import { formatBytesForMessage } from '@/core/config/uploadMaxSize'
import { type ImageCrop, type RasterHeader, rasterHeader } from './physicalImageCrop'

const MAX_HEADER_BYTES = 2 * 1024 * 1024
const MAX_SOURCE_BYTES = 50 * 1024 * 1024
const MAX_PIXELS = 64_000_000
const MAX_OUTPUT_BYTES = 100_000_000

type PreparedImage = {
  file: File
  dimensions: { width: number; height: number }
  sourceDimensions: { width: number; height: number }
}

export type ImageWorkerRequest = {
  source: File
  header: RasterHeader
  crop?: ImageCrop
  maxLongEdge: number
  maxOutputBytes: number
  maxPixels: number
}

type ImageWorkerResponse = { result: PreparedImage } | { error: string }

export async function planImagePreparation(source: File, maxLongEdge: number, crop?: ImageCrop) {
  const mime = source.type.toLowerCase()
  if (
    !crop &&
    (mime === 'image/svg+xml' ||
      ((!mime || mime === 'application/octet-stream') && /\.svg$/i.test(source.name)))
  )
    return
  const prefix = new Uint8Array(await source.slice(0, MAX_HEADER_BYTES).arrayBuffer())
  if (!crop && /^(GIF87a|GIF89a)$/.test(String.fromCharCode(...prefix.subarray(0, 6)))) return

  let header: RasterHeader
  try {
    header = rasterHeader(prefix)
  } catch {
    throw new Error(
      'Image preparation supports JPEG, PNG and WebP. Choose a supported image or disable automatic image preparation.'
    )
  }
  const declaredApng = mime === 'image/apng' && header.mimeType === 'image/png'
  if (mime && mime !== 'application/octet-stream' && mime !== header.mimeType && !declaredApng) {
    throw new Error('The image content does not match the selected file type.')
  }
  if (header.width <= 0 || header.height <= 0) throw new Error('The image has invalid dimensions.')
  if (!crop && Math.max(header.width, header.height) <= maxLongEdge) return
  if (declaredApng) {
    throw new Error(
      'Animated PNG cannot be resized safely. Choose a smaller file or disable image preparation.'
    )
  }
  if (source.size > MAX_SOURCE_BYTES || header.width * header.height > MAX_PIXELS) {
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
  maxOutputBytes,
  signal,
  onProcessing,
}: {
  source: File
  crop?: ImageCrop
  maxLongEdge: number
  maxOutputBytes: number
  signal: AbortSignal
  onProcessing?: () => void
}): Promise<PreparedImage | undefined> {
  signal.throwIfAborted()
  const header = await planImagePreparation(source, maxLongEdge, crop)
  signal.throwIfAborted()
  if (!header) return
  if (typeof Worker === 'undefined')
    throw new Error('This browser does not support background image preparation.')
  const limit = Math.min(maxOutputBytes, MAX_OUTPUT_BYTES)
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./imageOptimization.worker.js', import.meta.url), {
      type: 'module',
    })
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
    worker.onerror = () =>
      fail(new Error('The browser could not prepare the image. Try another browser or file.'))
    worker.onmessageerror = () => fail(new Error('The prepared image could not be read.'))
    worker.onmessage = ({ data }: MessageEvent<ImageWorkerResponse>) => {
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
        fail(new Error('Image preparation returned an invalid file.'))
        return
      }
      if (result.file.size > limit) {
        fail(
          new Error(`The prepared image exceeds the ${formatBytesForMessage(limit)} upload limit.`)
        )
        return
      }
      cleanup()
      resolve(result)
    }
    try {
      onProcessing?.()
      worker.postMessage({
        source,
        crop,
        header,
        maxLongEdge,
        maxOutputBytes: limit,
        maxPixels: MAX_PIXELS,
      } satisfies ImageWorkerRequest)
    } catch (error) {
      fail(error)
    }
  })
}
