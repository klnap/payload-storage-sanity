import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { imageOutputDimensions } from '@/core/processing/imageGeometry'
import { validateRasterSource } from '@/core/processing/rasterValidation'

export type ImageCrop = {
  unit?: string
  x: number
  y: number
  width: number
  height: number
}

export type NormalizedFocalPoint = { x: number; y: number }

export type PixelCrop = { left: number; top: number; width: number; height: number }

const MAX_DECODED_PIXELS = 50_000_000

export type RasterHeader = { mimeType: string; width: number; height: number }

export function rasterHeader(bytes: Uint8Array): RasterHeader {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return {
      mimeType: 'image/png',
      width: view.getUint32(16),
      height: view.getUint32(20),
    }
  }
  if (bytes.length >= 12 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) break
      while (bytes[offset] === 0xff) offset++
      const marker = bytes[offset++]
      if (offset + 2 > bytes.length) break
      if (marker === 0xd9 || marker === 0xda) break
      const length = view.getUint16(offset)
      if (length < 2 || offset + length > bytes.length) break
      if (
        [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(
          marker
        ) &&
        length >= 8
      ) {
        return {
          mimeType: 'image/jpeg',
          height: view.getUint16(offset + 3),
          width: view.getUint16(offset + 5),
        }
      }
      offset += length
    }
  }
  if (
    bytes.length >= 25 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP'
  ) {
    const chunk = String.fromCharCode(...bytes.subarray(12, 16))
    if (chunk === 'VP8X' && bytes.length >= 30) {
      return {
        mimeType: 'image/webp',
        width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
        height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16),
      }
    }
    if (chunk === 'VP8L' && bytes[20] === 0x2f && bytes.length >= 25) {
      return {
        mimeType: 'image/webp',
        width: 1 + bytes[21] + ((bytes[22] & 0x3f) << 8),
        height: 1 + ((bytes[22] >> 6) & 0x03) + (bytes[23] << 2) + ((bytes[24] & 0x0f) << 10),
      }
    }
    if (
      chunk === 'VP8 ' &&
      bytes.length >= 30 &&
      bytes[23] === 0x9d &&
      bytes[24] === 0x01 &&
      bytes[25] === 0x2a
    ) {
      return {
        mimeType: 'image/webp',
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      }
    }
  }
  throw new MediaError(K.imageCropUnsupportedFormat)
}

function finite(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new MediaError(K.imageCropNonFinite, { field: label })
  return value
}

export function resolvePhysicalImageCrop(
  crop: ImageCrop,
  sourceWidth: number,
  sourceHeight: number,
  maxPixels = MAX_DECODED_PIXELS
): PixelCrop {
  if (!Number.isSafeInteger(sourceWidth) || sourceWidth <= 0) {
    throw new MediaError(K.imageCropInvalidDimensions)
  }
  if (!Number.isSafeInteger(sourceHeight) || sourceHeight <= 0) {
    throw new MediaError(K.imageCropInvalidDimensions)
  }

  const unitScale =
    crop.unit === 'px' ? 1 : crop.unit == null || crop.unit === '%' ? undefined : null
  if (unitScale === null)
    throw new MediaError(K.imageCropUnsupportedUnit, { unit: crop.unit ?? '' })

  const x = finite(crop.x, 'x')
  const y = finite(crop.y, 'y')
  const width = finite(crop.width, 'width')
  const height = finite(crop.height, 'height')
  const scaleX = unitScale ?? sourceWidth / 100
  const scaleY = unitScale ?? sourceHeight / 100
  const left = Math.round(x * scaleX)
  const top = Math.round(y * scaleY)
  const pixelWidth = Math.round(width * scaleX)
  const pixelHeight = Math.round(height * scaleY)

  if (
    left < 0 ||
    top < 0 ||
    pixelWidth <= 0 ||
    pixelHeight <= 0 ||
    left + pixelWidth > sourceWidth ||
    top + pixelHeight > sourceHeight
  ) {
    throw new MediaError(K.imageCropBounds)
  }

  if (pixelWidth * pixelHeight > maxPixels) {
    throw new MediaError(K.imageCropPixelLimit)
  }

  return { left, top, width: pixelWidth, height: pixelHeight }
}

export function remapFocalPointToCrop(
  focalPoint: NormalizedFocalPoint,
  crop: ImageCrop,
  sourceWidth?: number,
  sourceHeight?: number
): NormalizedFocalPoint {
  const x = Math.min(100, Math.max(0, finite(focalPoint.x, 'focal point x')))
  const y = Math.min(100, Math.max(0, finite(focalPoint.y, 'focal point y')))
  const scaleX = crop.unit === 'px' ? 100 / (sourceWidth ?? 0) : 1
  const scaleY = crop.unit === 'px' ? 100 / (sourceHeight ?? 0) : 1
  if (crop.unit === 'px' && (!sourceWidth || !sourceHeight)) {
    throw new MediaError(K.imageCropMissingDimensions)
  }
  const cropX = crop.x * scaleX
  const cropY = crop.y * scaleY
  const cropWidth = crop.width * scaleX
  const cropHeight = crop.height * scaleY
  if (cropWidth <= 0 || cropHeight <= 0) throw new MediaError(K.uploadInvalidCrop)
  return {
    x: Math.min(100, Math.max(0, ((x - cropX) / cropWidth) * 100)),
    y: Math.min(100, Math.max(0, ((y - cropY) / cropHeight) * 100)),
  }
}

export function hasPhysicalImageCrop(crop: ImageCrop | null | undefined): crop is ImageCrop {
  if (!crop) return false
  const unit = crop.unit ?? '%'
  if (unit === '%') {
    return crop.x !== 0 || crop.y !== 0 || crop.width !== 100 || crop.height !== 100
  }
  return true
}

export function isImageCrop(value: unknown): value is ImageCrop {
  if (!value || typeof value !== 'object') return false
  const crop = value as Partial<ImageCrop>
  return (
    typeof crop.x === 'number' &&
    typeof crop.y === 'number' &&
    typeof crop.width === 'number' &&
    typeof crop.height === 'number' &&
    (crop.unit == null || crop.unit === '%' || crop.unit === 'px')
  )
}

function canvasBlob(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  type: string,
  quality: number
): Promise<Blob> {
  const lossyQuality = type === 'image/png' ? undefined : quality
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type, quality: lossyQuality })
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new MediaError(K.imageCropEncodingFailed))),
      type,
      lossyQuality
    )
  })
}

export async function renderRasterImage(
  source: Blob,
  filename: string,
  mimeType: string,
  {
    crop,
    signal,
    maxPixels,
    maxLongEdge,
    quality,
  }: {
    crop?: ImageCrop
    signal?: AbortSignal
    maxPixels: number
    maxLongEdge?: number
    quality: number
  }
) {
  if (typeof createImageBitmap !== 'function') {
    throw new MediaError(K.imageCropUnsupportedBrowser)
  }
  validateRasterSource(new Uint8Array(await source.arrayBuffer()), mimeType)
  signal?.throwIfAborted()
  const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
  try {
    if (signal?.aborted) throw new DOMException('Image processing cancelled.', 'AbortError')
    if (bitmap.width * bitmap.height > maxPixels) {
      throw new MediaError(K.imageCropPixelLimit)
    }
    const rect = crop
      ? resolvePhysicalImageCrop(crop, bitmap.width, bitmap.height, maxPixels)
      : { left: 0, top: 0, width: bitmap.width, height: bitmap.height }
    const dimensions = imageOutputDimensions(rect.width, rect.height, maxLongEdge)
    const canvas: HTMLCanvasElement | OffscreenCanvas =
      typeof OffscreenCanvas === 'function'
        ? new OffscreenCanvas(dimensions.width, dimensions.height)
        : Object.assign(document.createElement('canvas'), {
            width: dimensions.width,
            height: dimensions.height,
          })
    const context = canvas.getContext('2d', { colorSpace: 'srgb' })
    if (!context) throw new MediaError(K.imageCropPreparationFailed)
    context.imageSmoothingQuality = 'high'
    context.drawImage(
      bitmap,
      rect.left,
      rect.top,
      rect.width,
      rect.height,
      0,
      0,
      dimensions.width,
      dimensions.height
    )
    const blob = await canvasBlob(canvas, mimeType, quality).catch(() => {
      signal?.throwIfAborted()
      throw new MediaError(K.imageCropEncodingFailed)
    })
    signal?.throwIfAborted()
    if (blob.type !== mimeType) {
      throw new MediaError(K.imageCropUnsupportedEncoder, { mimeType })
    }
    const header = new Uint8Array(await blob.slice(0, 2 * 1024 * 1024).arrayBuffer())
    let actual: RasterHeader
    try {
      actual = rasterHeader(header)
    } catch {
      throw new MediaError(K.imageCropEncodingFailed)
    }
    if (
      actual.mimeType !== mimeType ||
      actual.width !== dimensions.width ||
      actual.height !== dimensions.height
    ) {
      throw new MediaError(K.imageCropEncodingFailed)
    }
    signal?.throwIfAborted()
    const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType.slice('image/'.length)
    const stem = filename.replace(/\.[^.]+$/, '') || 'image'
    return {
      file: new File([blob], `${stem}.${extension}`, {
        type: mimeType,
        lastModified: Date.now(),
      }),
      dimensions,
      sourceDimensions: { width: bitmap.width, height: bitmap.height },
    }
  } finally {
    bitmap.close()
  }
}
