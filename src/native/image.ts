import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import type { ResolvedImageOptimization } from '@/core/config/assetOptimization'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type { NativeAdapter } from '@/core/processing/nativeContract'
import { NATIVE_IMAGE_BYTES } from '@/core/processing/nativeLimits'
import { ImagePreparationSkipped, inspectRasterMetadata } from '@/core/processing/rasterMetadata'
import { assertCrop, nativeRun } from './resources'

const PIXELS = 25_000_000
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
        let preservation: ReturnType<typeof inspectRasterMetadata>
        try {
          preservation = inspectRasterMetadata(bytes, input.mimeType, Boolean(crop))
        } catch (error) {
          if (error instanceof ImagePreparationSkipped)
            throw new MediaError(K.imageCropPreparationFailed)
          throw new MediaError(K.videoSourceMalformed)
        }
        const options = { limitInputPixels: PIXELS, failOn: 'warning' } as const
        const raster = sharp(bytes, options)
        const metadata = await raster.metadata()
        const { width, height } = metadata.autoOrient
        const longEdge = policy ? policy.maxLongEdge : Math.max(width, height)
        if (metadata.format !== format || (metadata.pages ?? 1) !== 1 || metadata.hasProfile)
          throw new MediaError(K.imageCropPreparationFailed)
        if (!crop && Math.max(width, height) <= longEdge) return null
        if (crop) assertCrop(crop, width, height)

        // Sharp applies crop before rotation in some pipelines. Normalize in a separate
        // bounded raw image only when an oriented crop needs a stable coordinate space.
        const oriented =
          crop && preservation.orientation !== 1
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
        const transformed = await image
          .resize({ width: longEdge, height: longEdge, fit: 'inside', withoutEnlargement: true })
          .toFormat(format)
          .timeout({ seconds: 25 })
          .toBuffer({ resolveWithObject: true })
        const dimensions = { width: transformed.info.width, height: transformed.info.height }
        const restored = await preservation.restore(
          new Blob([new Uint8Array(transformed.data)], { type: input.mimeType }),
          dimensions
        )
        if (restored.size > Math.min(input.maxOutputBytes, NATIVE_IMAGE_BYTES))
          throw new MediaError(K.imageCropFileLimit)
        const result = Buffer.from(await restored.arrayBuffer())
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
