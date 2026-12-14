'use client'

import { type ComponentProps, lazy } from 'react'
import { AssetUpload } from './AssetUpload'

type UploadProps = ComponentProps<typeof AssetUpload>

const YouTubeVideoPreview = lazy(() =>
  import('./preview/YouTubeVideoPreview').then(({ YouTubeVideoPreview }) => ({
    default: YouTubeVideoPreview,
  }))
)

export function AssetUploadNextVideo(props: UploadProps) {
  return <AssetUpload {...props} VideoPlayer={YouTubeVideoPreview} />
}
