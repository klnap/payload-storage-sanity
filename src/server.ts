import type { NativeProcessing } from '@/core/processing/nativeContract'
import { createNativeProcessingEndpoints } from '@/payload/endpoints/nativeProcessing'
import { createSanityStorage, type SanityStorageOptions } from '@/payload/plugin'

export type {
  Asset,
  AssetOptimizationOptions,
  AudioAsset,
  FileAsset,
  ImageAsset,
  ImageOptimizationOptions,
  PopulateFn,
  PopulateOptions,
  PopulateSelect,
  PreviewSize,
  ProcessingMode,
  ProcessingOptions,
  SanityStorageCollectionOptions,
  SanityStorageLocalizedField,
  SanityStorageMode,
  SanityStorageOptions,
  SanityStorageUploadMaxSizeInput,
  UploadTransport,
  VideoAsset,
  VideoOptimizationOptions,
} from './index'
export { createPopulate, fullPopulate } from './index'

const native: NativeProcessing & { createEndpoints: typeof createNativeProcessingEndpoints } = {
  createEndpoints: createNativeProcessingEndpoints,
  image: {
    async verify() {
      try {
        await (await import('@/native/image')).nativeImage.verify()
      } catch (cause) {
        throw new Error(
          'payload-storage-sanity: install a compatible Sharp build for server image processing.',
          { cause }
        )
      }
    },
    async run(...args) {
      return (await import('@/native/image')).nativeImage.run(...args)
    },
  },
  video: {
    async verify() {
      await (await import('@/native/video')).nativeVideo.verify()
    },
    async run(...args) {
      return (await import('@/native/video')).nativeVideo.run(...args)
    },
  },
}

export function sanityStorage(options: SanityStorageOptions) {
  return createSanityStorage(options, native)
}
