import type { SanityImagePalette } from '@/sanity/assets/asset'

/** Text fields are resolved to the requested locale, or returned as a map for locale="all". */
export type AssetText = string | Record<string, string | null> | null

type VisualDimensions = {
  width?: number
  height?: number
  aspectRatio?: number
}

/** Image presentation data derived from the native Payload fields and Sanity image snapshot. */
export type AssetImagePresentation = VisualDimensions & {
  lqip?: string
  palette?: SanityImagePalette
  blurHash?: string
  thumbHash?: string
}

/** A poster belongs to its video. Source frame timestamps stay in the persisted document. */
export type AssetPoster = {
  url: string
} & AssetImagePresentation

// Keep the common flat projection, including its legacy optional visual fields.
type AssetMetadata = {
  id: string | number
  url: string
  filename: string | null
  filesize: number | null
  title: string | null
  alt: AssetText
  caption: AssetText
  credit: AssetText
  focalX: number
  focalY: number
  poster: AssetPoster | null
} & AssetImagePresentation

/** A populated image with a known image MIME. */
export type ImageAsset = AssetMetadata & { mimeType: `image/${string}` }

/** A populated video, backed by a native Sanity file asset. */
export type VideoAsset = AssetMetadata & { mimeType: `video/${string}` }

/** A populated audio file, backed by a native Sanity file asset. */
export type AudioAsset = AssetMetadata & { mimeType: `audio/${string}` }

/** A populated generic file or a legacy asset whose MIME is unknown. */
export type FileAsset = AssetMetadata & { mimeType: string | null }

/** The normalized populated relationship. The provider snapshot stays on the Payload document. */
export type Asset = ImageAsset | VideoAsset | AudioAsset | FileAsset
