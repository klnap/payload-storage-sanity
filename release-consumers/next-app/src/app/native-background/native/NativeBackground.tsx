'use client'

import BackgroundPlayer from 'next-video/background-player'
import type { ComponentProps } from 'react'
import type { VideoAsset } from '@klnap/payload-storage-sanity'

export function NativeBackground({ asset }: { asset: VideoAsset }) {
  const poster = new URL(asset.poster!.url)
  poster.searchParams.set('auto', 'format')
  poster.searchParams.set('w', '640')
  poster.searchParams.set('q', '80')
  const playback: Pick<ComponentProps<'video'>, 'preload' | 'crossOrigin'> = {
    preload: 'none',
    crossOrigin: undefined,
  }
  return (
    <BackgroundPlayer
      src={asset.url!}
      poster={poster.toString()}
      {...playback}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        objectPosition: `${asset.focalX}% ${asset.focalY}%`,
      }}
    />
  )
}
