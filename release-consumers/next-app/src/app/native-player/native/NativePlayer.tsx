'use client'

import Player from 'next-video/player'
import type { VideoAsset } from '@klnap/payload-storage-sanity'
import { fixedPosterUrl } from '../../media/fixtures'

export function NativePlayer({ asset }: { asset: VideoAsset }) {
  const focalX = asset.focalX ?? 50
  const focalY = asset.focalY ?? 50
  // next-video currently omits preload from its native declarations but forwards it to <video>.
  const preloadProps = { preload: 'none' as const }
  return (
    <Player
      {...preloadProps}
      src={asset.url!}
      poster={fixedPosterUrl}
      controls
      playsInline
      muted={false}
      autoPlay={false}
      loop={false}
      crossOrigin={undefined}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        objectPosition: `${focalX}% ${focalY}%`,
      }}
    />
  )
}
