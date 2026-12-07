'use client'

import Image from 'next/image'
import Player from 'next-video/player'
import type { VideoAsset } from '@klnap/payload-storage-sanity'
import { sanityImageLoader } from '@klnap/payload-storage-sanity/consumers/next'

export function NativeManagedPlayer({ asset }: { asset: VideoAsset }) {
  const focalX = asset.focalX ?? 50
  const focalY = asset.focalY ?? 50
  // next-video currently omits preload from its native declarations but forwards it to <video>.
  const preloadProps = { preload: 'none' as const }
  return (
    <Player
      {...preloadProps}
      src={asset.url!}
      controls
      playsInline
      autoPlay={false}
      muted={false}
      loop={false}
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
    </Player>
  )
}
