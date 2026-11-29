'use client'

import Player from 'next-video/player'
import YT from 'player.style/yt/react'
import type { ComponentProps } from 'react'
import { MediaAssetUpload } from './MediaAssetUpload'

type UploadProps = ComponentProps<typeof MediaAssetUpload>
type PreviewProps = { src: string; poster?: string; className?: string }

function YouTubeVideoPreview({ src, poster, className }: PreviewProps) {
  return <Player className={className} controls playsInline poster={poster} src={src} theme={YT} />
}

export function MediaAssetUploadNextVideo(props: UploadProps) {
  return <MediaAssetUpload {...props} VideoPlayer={YouTubeVideoPreview} />
}
