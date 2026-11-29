import type { JsonValue } from '@/core/contracts'

/** Sanity `imageExifMetadata` values are often scalars but may include serialized Buffers. */
export type SanityExifValue = JsonValue

export type SanityExif = { [key: string]: SanityExifValue }

export const SANITY_IMAGE_METADATA_EXTRACT = [
  'exif',
  'location',
  'lqip',
  'blurhash',
  'thumbhash',
  'palette',
] as const

export type SanityPaletteSwatch = {
  background: string
  foreground: string
  population: number
  title: string
}

export type SanityImagePalette = {
  dominant?: SanityPaletteSwatch
  vibrant?: SanityPaletteSwatch
  darkVibrant?: SanityPaletteSwatch
  lightVibrant?: SanityPaletteSwatch
  darkMuted?: SanityPaletteSwatch
  lightMuted?: SanityPaletteSwatch
  muted?: SanityPaletteSwatch
}

export type SanityImageDimensions = {
  width: number
  height: number
  aspectRatio: number
}

export type SanityGeopoint = {
  _type: 'geopoint'
  lat: number
  lng: number
  alt?: number
}

/** Mirrors `sanity.imageAsset.metadata` (dereferenced asset). */
export type SanityAssetMetadata = {
  dimensions?: SanityImageDimensions
  lqip?: string
  blurHash?: string
  thumbHash?: string
  hasAlpha?: boolean
  isOpaque?: boolean
  location?: SanityGeopoint
  palette?: SanityImagePalette
  exif?: SanityExif
}

/** Optional technical metadata returned with generic Sanity file assets. */
export type SanityFileAssetMetadata = {
  dimensions?: SanityImageDimensions
  duration?: number
}

/** Mirrors `sanity.imageAsset` (dereferenced `asset->`). */
export type SanityImageAsset = {
  _id: string
  _type: 'sanity.imageAsset'
  _createdAt: string
  _updatedAt: string
  _rev: string
  assetId: string
  extension: string
  mimeType: string
  originalFilename?: string
  path: string
  sha1hash: string
  size: number
  url: string
  metadata?: SanityAssetMetadata
}

/** Mirrors `sanity.fileAsset` (dereferenced `asset->` for non-image uploads). */
export type SanityFileAsset = {
  _id: string
  _type: 'sanity.fileAsset'
  _createdAt: string
  _updatedAt: string
  _rev: string
  assetId: string
  extension: string
  mimeType: string
  originalFilename?: string
  path: string
  sha1hash: string
  size: number
  url: string
  metadata?: SanityFileAssetMetadata
}

/** Union of all asset documents supported by Sanity (images and generic files). */
export type SanityAsset = SanityImageAsset | SanityFileAsset

export type SanityAssetReference = {
  _type: 'reference'
  _ref: string
}
