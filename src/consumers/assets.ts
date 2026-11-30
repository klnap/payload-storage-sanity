import type { SanityImagePalette } from '@/sanity/assets/asset'

/** Text fields are resolved to the requested locale, or returned as a map for locale="all". */
export type AssetText = string | Record<string, string | null> | null

/** Image presentation data derived from the native Payload fields and Sanity image snapshot. */
export type AssetImagePresentation = {
  width?: number
  height?: number
  aspectRatio?: number
  lqip?: string
  palette?: SanityImagePalette
  blurHash?: string
  thumbHash?: string
}

/** A poster belongs to its video. Source frame timestamps stay in the persisted document. */
export type AssetPoster = {
  url: string
} & AssetImagePresentation

/** The normalized populated relationship shape. It contains no provider asset document. */
export type Asset = {
  id: string | number
  url: string
  filename: string | null
  mimeType: string | null
  filesize: number | null
  title: string | null
  alt: AssetText
  caption: AssetText
  credit: AssetText
  focalX: number
  focalY: number
  poster: AssetPoster | null
} & AssetImagePresentation

/** Image- and video-specific names for consumers that know the MIME type at the call site. */
export type ImageAsset = Asset & { mimeType: `image/${string}` }
export type VideoAsset = Asset & { mimeType: `video/${string}` }
export type AudioAsset = Asset & { mimeType: `audio/${string}` }
export type FileAsset = Asset & { mimeType: string }
