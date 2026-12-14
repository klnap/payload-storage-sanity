import { formatBytesForMessage } from '@/core/config/uploadMaxSize'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { ImagePreparationSkipped } from '@/core/processing/rasterValidation'
import type { ImageWorkerRequest } from './imageOptimization'
import { renderRasterImage } from './physicalImageCrop'

async function prepare({
  source,
  header,
  crop,
  maxLongEdge,
  maxOutputBytes,
  maxPixels,
  quality,
}: ImageWorkerRequest) {
  try {
    if (typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function') {
      self.postMessage({ unavailable: true })
      return
    }
    const result = await renderRasterImage(source, source.name, header.mimeType, {
      crop,
      maxLongEdge,
      maxPixels,
      quality,
    })
    if (result.file.size > maxOutputBytes) {
      throw new ImagePreparationSkipped(
        `The prepared image exceeds the ${formatBytesForMessage(maxOutputBytes)} upload limit.`
      )
    }
    self.postMessage({ result })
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
