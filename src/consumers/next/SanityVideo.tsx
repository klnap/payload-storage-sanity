import type { ComponentProps } from 'react'
import type { Asset } from '@/consumers/assets'
import { focalObjectPosition } from '@/consumers/image/focalObjectPosition'
import { buildSanityVideoPosterUrl, buildSanityVideoUrl } from '@/consumers/video'

export type SanityVideoProps = Omit<ComponentProps<'video'>, 'src' | 'poster'> & {
  asset: Asset | null | undefined
  cdnBaseUrl?: string
  /** `contain` centers the full frame; `cover` applies shared focal coordinates. */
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
  if (!asset?.url) return null

  const src = buildSanityVideoUrl(asset, cdnBaseUrl)
  if (!src) return null

  const poster = buildSanityVideoPosterUrl(asset.poster, cdnBaseUrl) ?? undefined

  return (
    <video
      {...videoProps}
      src={src}
      poster={poster}
      style={{
        ...style,
        objectFit,
        objectPosition: objectFit === 'cover' ? focalObjectPosition(asset) : 'center',
      }}
    />
  )
}
