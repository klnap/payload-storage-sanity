export type { MediaAsset, MediaPoster, MediaType } from '@/consumers/assets'
export type {
  SanityImageAssetMapping,
  SanityImageAssetPath,
} from '@/consumers/image/resolveMappedPopulateAsset'
export { type CreateSanityImageOptions, createSanityImage } from './SanityImage/createSanityImage'
export { SanityImage, type SanityImageProps } from './SanityImage/SanityImage'
export { SanityVideo, type SanityVideoProps } from './SanityVideo'
export {
  type CreateSanityImageLoaderOptions,
  createSanityImageLoader,
  sanityImageLoader,
} from './sanityImageLoader'
