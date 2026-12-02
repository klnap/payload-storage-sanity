'use client'

import BackgroundPlayer from 'next-video/background-player'
import type { VideoAsset } from '@klnap/payload-storage-sanity'
import { fixedPosterUrl } from '../../media/fixtures'

export function NativeBackground({ asset }: { asset: VideoAsset }) {
  // next-video currently omits preload from its native declarations but forwards it to <video>.
  const preloadProps = { preload: 'none' as const }
  return (
    <BackgroundPlayer
      {...preloadProps}
      src={asset.url!}
      poster={fixedPosterUrl}
      crossOrigin={undefined}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        objectPosition: `${asset.focalX}% ${asset.focalY}%`,
      }}
    />
  )
}
