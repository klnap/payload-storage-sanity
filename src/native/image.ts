import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import type { ResolvedImageOptimization } from '@/core/config/assetOptimization'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { imageOutputDimensions } from '@/core/processing/imageGeometry'
import type { NativeAdapter } from '@/core/processing/nativeContract'
import { NATIVE_IMAGE_BYTES } from '@/core/processing/nativeLimits'
import { isAnimatedPng } from '@/core/processing/rasterValidation'
import { assertCrop, nativeRun } from './resources'

const JPEG_INPUT_PIXELS = 60_000_000
const OTHER_IMAGE_INPUT_PIXELS = 25_000_000
const formats = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
} as const

export const nativeImage: NativeAdapter<ResolvedImageOptimization> = {
  async verify() {
    if (!sharp.versions.vips) throw new Error('Sharp could not initialize libvips.')
  },
  run(input, policy, accept) {
    return nativeRun(
      input,
      NATIVE_IMAGE_BYTES,
      input.operation.kind === 'optimize',
      accept,
      async (source, output, signal) => {
        const format = Object.hasOwn(formats, input.mimeType)
          ? formats[input.mimeType as keyof typeof formats]
          : undefined
        if (!format || input.operation.kind === 'poster')
          throw new MediaError(K.imageCropPreparationFailed)
        const bytes = await readFile(source, { signal })
        const crop = input.operation.kind === 'crop' ? input.operation.rect : undefined
        const limitInputPixels = format === 'jpeg' ? JPEG_INPUT_PIXELS : OTHER_IMAGE_INPUT_PIXELS
        const options = { limitInputPixels, failOn: 'warning' } as const
        const raster = sharp(bytes, options)
        let metadata: Awaited<ReturnType<typeof raster.metadata>>
        try {
          metadata = await raster.metadata()
        } catch (error) {
          if (error instanceof Error && error.message === 'Input image exceeds pixel limit')
            throw new MediaError(K.imageCropPixelLimit)
          throw new MediaError(K.imageSourceMalformed)
        }
        if (!metadata.width || !metadata.height) throw new MediaError(K.imageSourceMalformed)
        if (metadata.width * metadata.height > limitInputPixels)
          throw new MediaError(K.imageCropPixelLimit)
        const { width, height } = metadata.autoOrient
        const longEdge = policy ? policy.maxLongEdge : Math.max(width, height)
        if (metadata.format !== format) throw new MediaError(K.imageCropMimeMismatch)
        if ((metadata.pages ?? 1) !== 1 || (format === 'png' && isAnimatedPng(bytes)))
          throw new MediaError(K.imageCropPreparationFailed)
        if (!crop && Math.max(width, height) <= longEdge) return null
        if (crop) assertCrop(crop, width, height)

        // Sharp applies crop before rotation in some pipelines. Normalize in a separate
        // bounded raw image only when an oriented crop needs a stable coordinate space.
        const oriented =
          crop && (metadata.orientation ?? 1) !== 1
            ? await raster
                .autoOrient()
                .raw()
                .timeout({ seconds: 25 })
                .toBuffer({ resolveWithObject: true })
            : undefined
        signal.throwIfAborted()
        const image = oriented
          ? sharp(oriented.data, { ...options, raw: oriented.info })
          : raster.autoOrient()
        if (crop) image.extract(crop)
        const dimensions = imageOutputDimensions(
          crop?.width ?? width,
          crop?.height ?? height,
          longEdge
        )
        const quality = policy ? policy.quality : undefined
        const result = await image
          .resize({ ...dimensions, fit: 'fill' })
          .toFormat(format, format === 'png' || quality === undefined ? undefined : { quality })
          .timeout({ seconds: 25 })
          .toBuffer()
        if (result.length > Math.min(input.maxOutputBytes, NATIVE_IMAGE_BYTES))
          throw new MediaError(K.imageCropFileLimit)
        const verified = await sharp(result, options).metadata()
        if (
          verified.format !== format ||
          verified.width !== dimensions.width ||
          verified.height !== dimensions.height ||
          verified.hasAlpha !== metadata.hasAlpha ||
          (verified.orientation ?? 1) !== 1
        )
          throw new MediaError(K.imageCropEncodingFailed)
        await writeFile(output, result, { flag: 'wx', mode: 0o600, signal })
        return { mimeType: input.mimeType, ...dimensions }
      }
    )
  },
}
