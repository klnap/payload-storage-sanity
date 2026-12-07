'use client'

import Player from 'next-video/player'
import type { ComponentProps } from 'react'
import type { VideoAsset } from '@klnap/payload-storage-sanity'

export function NativePlayer({ asset }: { asset: VideoAsset }) {
  const poster = new URL(asset.poster!.url)
  poster.searchParams.set('auto', 'format')
  poster.searchParams.set('w', '640')
  poster.searchParams.set('q', '80')
  const playback: Pick<ComponentProps<'video'>, 'preload' | 'crossOrigin'> = {
    preload: 'none',
    crossOrigin: undefined,
  }
  return (
    <Player
      src={asset.url!}
      poster={poster.toString()}
      controls
      {...playback}
      playsInline
      muted={false}
      autoPlay={false}
      loop={false}
      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
    />
  )
}
