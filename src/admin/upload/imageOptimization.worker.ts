import { formatBytesForMessage } from '@/core/config/uploadMaxSize'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { ImagePreparationSkipped, inspectRasterMetadata } from '@/core/processing/rasterMetadata'
import type { ImageWorkerRequest } from './imageOptimization'
import { rasterHeader, renderRasterImage } from './physicalImageCrop'

async function prepare({
  source,
  header,
  crop,
  maxLongEdge,
  maxOutputBytes,
  maxPixels,
}: ImageWorkerRequest) {
  try {
    if (typeof OffscreenCanvas !== 'function') {
      throw new ImagePreparationSkipped('This browser cannot encode images in the background.')
    }
    if (typeof createImageBitmap !== 'function') {
      throw new ImagePreparationSkipped('This browser cannot decode images for preparation.')
    }
    const metadata = inspectRasterMetadata(
      new Uint8Array(await source.arrayBuffer()),
      header.mimeType,
      Boolean(crop)
    )
    const dimensions =
      metadata.orientation >= 5
        ? { width: header.height, height: header.width }
        : { width: header.width, height: header.height }
    const result = await renderRasterImage(source, source.name, header.mimeType, {
      crop,
      maxLongEdge,
      maxPixels,
      quality: 1,
      expectedDimensions: dimensions,
    })
    if (result.file.size > maxOutputBytes) {
      throw new ImagePreparationSkipped(
        `The prepared image exceeds the ${formatBytesForMessage(maxOutputBytes)} upload limit.`
      )
    }
    const restored = await metadata.restore(result.file, result.dimensions)
    if (restored.size > maxOutputBytes) {
      throw new ImagePreparationSkipped(
        `The prepared image exceeds the ${formatBytesForMessage(maxOutputBytes)} upload limit.`
      )
    }
    const actual = rasterHeader(
      new Uint8Array(await restored.slice(0, 2 * 1024 * 1024).arrayBuffer())
    )
    if (
      actual.mimeType !== header.mimeType ||
      actual.width !== result.dimensions.width ||
      actual.height !== result.dimensions.height
    ) {
      throw new ImagePreparationSkipped(
        'The browser could not produce the requested image dimensions or format.'
      )
    }
    self.postMessage({
      result: { ...result, file: new File([restored], result.file.name, { type: restored.type }) },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Image preparation failed.'
    const unsupportedCapability =
      error instanceof MediaError &&
      (error.key === K.imageCropUnsupportedBrowser ||
        error.key === K.imageCropUnsupportedEncoder ||
        error.key === K.imageCropEncodingFailed ||
        error.key === K.imageCropPreparationFailed)
    if (error instanceof ImagePreparationSkipped || unsupportedCapability) {
      self.postMessage({ skipped: message })
    } else {
      self.postMessage({ error: message })
    }
  }
}

self.addEventListener('message', (event: MessageEvent<ImageWorkerRequest>) => {
  void prepare(event.data)
})
