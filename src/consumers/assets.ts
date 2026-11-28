import type { SanityImageAsset } from '@/sanity/assets/asset'

export type MediaType = 'image' | 'video' | 'audio' | 'file'

export type MediaPoster = {
  asset: SanityImageAsset | null
  /** Position in the source video, in seconds. */
  timestamp: number | null
}

/** Flat DTO for successfully normalized populated media relationships. */
export type MediaAsset = {
  id: string | number
  url: string
  /** Missing only for legacy consumer data. Never implies browser playback support. */
  mediaType?: MediaType
  /** Image metadata, present when the Sanity asset provides it. */
  width?: number
  height?: number
  aspectRatio?: number
  /** Video duration in seconds, when available. */
  duration?: number
  /** Optional poster owned by this media document. */
  poster?: MediaPoster | null
  /** Always present: 50 when the asset has no focal point. */
  focalX: number
  focalY: number
  /** Resolved for request locale; `null` when missing or empty (always present on preset `default`). */
  alt: string | null
  lqip?: string
}
