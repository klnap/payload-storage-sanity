'use client'

import BackgroundPlayer from 'next-video/background-player'
import Image from 'next/image'
import type { VideoAsset } from '@klnap/payload-storage-sanity'
import { sanityImageLoader } from '@klnap/payload-storage-sanity/consumers/next'

export function NativeManagedBackground({ asset }: { asset: VideoAsset }) {
  const focalX = asset.focalX ?? 50
  const focalY = asset.focalY ?? 50
  // next-video currently omits preload from its native declarations but forwards it to <video>.
  const preloadProps = { preload: 'none' as const }
  return (
    <BackgroundPlayer
      {...preloadProps}
      src={asset.url!}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        objectPosition: `${focalX}% ${focalY}%`,
      }}
    >
      {asset.poster?.url ? (
        <div slot='poster' style={{ position: 'relative', width: '100%', height: '100%' }}>
          <Image
            alt=''
            fill
            loader={sanityImageLoader}
            quality={80}
            sizes='(max-width: 640px) 90vw, 640px'
            src={asset.poster.url}
            style={{ objectFit: 'cover', objectPosition: `${focalX}% ${focalY}%` }}
          />
        </div>
      ) : null}
    </BackgroundPlayer>
  )
}
