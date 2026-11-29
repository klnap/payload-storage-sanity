import type { MediaAsset as FrameworkMediaAsset, MediaPoster, MediaType } from '../../src/consumers'
import {
  buildSanityImageUrl,
  buildSanityVideoUrl,
  type SanityAssetReference,
} from '../../src/consumers'
import {
  type MediaAsset,
  SanityImage,
  type SanityImageProps,
  SanityVideo,
  type SanityVideoProps,
} from '../../src/consumers/next'

type Page = {
  heroImage: MediaAsset
}

declare const page: Page

export function Hero({ image }: { image: MediaAsset }) {
  return <SanityImage asset={image} sizes='100vw' />
}

export function ProjectCard({ image }: { image: MediaAsset }) {
  return <SanityImage asset={image} sizes='(max-width: 768px) 100vw, 50vw' />
}

export function VideoPreview({ asset }: { asset: MediaAsset }) {
  return <SanityVideo asset={asset} controls objectFit='cover' />
}

const sameContract: FrameworkMediaAsset = page.heroImage
const mediaTypes: MediaType[] = ['image', 'video', 'audio', 'file']
const poster: MediaPoster = { asset: null, timestamp: null }
const video: MediaAsset = {
  id: 'video-1',
  url: 'https://cdn.sanity.io/files/project/dataset/video.mp4',
  mediaType: 'video',
  duration: 5,
  poster,
  focalX: 50,
  focalY: 50,
  alt: null,
}
const props: SanityImageProps = { asset: page.heroImage, sizes: '100vw' }
const url: string | null = buildSanityImageUrl(page.heroImage, { width: 960 })
const videoUrl: string | null = buildSanityVideoUrl(video)
const videoProps: SanityVideoProps = { asset: video, controls: true, objectFit: 'cover' }
const reference: SanityAssetReference = { _type: 'reference', _ref: 'image-id' }

type ApiImage = {
  media: {
    cdnUrl: string
    dimensions: { width: number; height: number }
  }
  description: string | null
}

declare const customImage: ApiImage
const customProps: SanityImageProps<ApiImage> = {
  asset: customImage,
  assetMapping: {
    url: 'media.cdnUrl',
    width: 'media.dimensions.width',
    height: 'media.dimensions.height',
    alt: 'description',
  },
  sizes: '100vw',
}

void sameContract
void mediaTypes
void video
void props
void url
void videoUrl
void videoProps
void reference
void customProps
