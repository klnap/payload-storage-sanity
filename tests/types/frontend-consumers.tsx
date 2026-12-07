import type { Asset as FrameworkAsset, AssetPoster, VideoAsset } from '../../src/consumers'
import {
  buildSanityImageUrl,
  buildSanityVideoUrl,
  type SanityAssetReference,
} from '../../src/consumers'
import {
  type Asset,
  SanityImage,
  type SanityImageProps,
  SanityVideo,
  type SanityVideoProps,
} from '../../src/consumers/next'

type Page = {
  heroImage: Asset
}

declare const page: Page

export function Hero({ image }: { image: Asset }) {
  return <SanityImage asset={image} sizes='100vw' />
}

export function ProjectCard({ image }: { image: Asset }) {
  return <SanityImage asset={image} sizes='(max-width: 768px) 100vw, 50vw' />
}

export function VideoPreview({ asset }: { asset: Asset }) {
  return <SanityVideo asset={asset} controls objectFit='cover' />
}

const sameContract: FrameworkAsset = page.heroImage
const poster: AssetPoster = { url: 'https://cdn.sanity.io/images/project/dataset/poster.jpg' }
const video: VideoAsset = {
  id: 'video-1',
  url: 'https://cdn.sanity.io/files/project/dataset/video.mp4',
  mimeType: 'video/mp4',
  filesize: null,
  filename: 'video.mp4',
  title: null,
  caption: null,
  credit: null,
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
void video
void props
void url
void videoUrl
void videoProps
void reference
void customProps

declare const publicImage: import('../../src').ImageAsset
declare const publicAudio: import('../../src').AudioAsset
declare const publicFile: import('../../src').FileAsset
const legacyFile: import('../../src').FileAsset = { ...publicFile, mimeType: null }
const projected: Array<import('../../src').Asset | null | undefined> = [
  publicImage,
  video,
  publicAudio,
  legacyFile,
  null,
  undefined,
]

// @ts-expect-error An audio MIME cannot satisfy the known video contract.
const wrongVideo: import('../../src').VideoAsset = publicAudio
// @ts-expect-error An unrestricted MIME cannot establish the image family.
const unclassifiedImage: import('../../src').ImageAsset = publicFile
// @ts-expect-error Crop is baked into the stored file, not projected as a rectangle.
const inventedCrop: import('../../src').ImageAsset = { ...publicImage, crop: { x: 10 } }

void projected
void wrongVideo
void unclassifiedImage
void inventedCrop
