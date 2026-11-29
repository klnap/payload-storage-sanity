import type { ComponentProps } from 'react'
import { buildSanityImageUrl } from '@/consumers/buildSanityImageUrl'
import type { MediaAsset } from '@/consumers/assets'
import { focalObjectPosition } from '@/consumers/image/focalObjectPosition'
import { buildSanityVideoUrl } from '@/consumers/video'

export type SanityVideoProps = Omit<ComponentProps<'video'>, 'src' | 'poster'> & {
  asset: MediaAsset | null | undefined
  cdnBaseUrl?: string
  /** `contain` preserves the full video composition; `cover` applies shared focal coordinates. */
  objectFit?: 'contain' | 'cover'
}

/** Plays the original Sanity file directly with the browser's native video element. */
export function SanityVideo({
  asset,
  cdnBaseUrl,
  objectFit = 'contain',
  style,
  ...videoProps
}: SanityVideoProps) {
  const src = buildSanityVideoUrl(asset, cdnBaseUrl)
  if (!src || !asset) return null

  const poster = asset.poster?.asset
    ? (buildSanityImageUrl(asset.poster.asset, { cdnBaseUrl }) ?? undefined)
    : undefined

  return (
    <video
      {...videoProps}
      src={src}
      poster={poster}
      style={{
        ...style,
        objectFit,
        objectPosition: focalObjectPosition(asset),
      }}
    />
  )
}
