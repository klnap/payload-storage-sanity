import { formatBytesForMessage } from '@/core/config/uploadMaxSize'
import type { ImageWorkerRequest } from './imageOptimization'
import { rasterHeader, renderRasterImage } from './physicalImageCrop'
import { inspectRasterMetadata } from './rasterMetadata'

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
      throw new Error('This browser cannot encode images in the background. Try another browser.')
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
      throw new Error(
        `The prepared image exceeds the ${formatBytesForMessage(maxOutputBytes)} upload limit.`
      )
    }
    const restored = await metadata.restore(result.file, result.dimensions)
    if (restored.size > maxOutputBytes) {
      throw new Error(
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
      throw new Error('The prepared image dimensions or format did not match the requested output.')
    }
    self.postMessage({
      result: { ...result, file: new File([restored], result.file.name, { type: restored.type }) },
    })
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'Image preparation failed.',
    })
  }
}

self.addEventListener('message', (event: MessageEvent<ImageWorkerRequest>) => {
  void prepare(event.data)
})
