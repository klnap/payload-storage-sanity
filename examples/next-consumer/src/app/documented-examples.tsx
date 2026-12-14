import { createSanityClient } from '@klnap/payload-storage-sanity/client'
import { buildSanityImageUrl, buildSanityVideoUrl } from '@klnap/payload-storage-sanity/consumers'
import {
  type Asset,
  type ImageAsset,
  SanityImage,
  SanityImageOrVideo,
  SanityVideo,
  type VideoAsset,
} from '@klnap/payload-storage-sanity/consumers/next'

export function DocumentedImage({ image }: { image: ImageAsset }) {
  return <SanityImage asset={image} sizes='(max-width: 768px) 100vw, 768px' quality={85} preload />
}

export function DocumentedPlayer({ video }: { video: VideoAsset }) {
  return (
    <SanityVideo
      asset={video}
      mode='player'
      controls
      preload='none'
      poster={{ sizes: '100vw', quality: 85, loading: 'lazy' }}
    />
  )
}

export function DocumentedBackground({ video }: { video: VideoAsset }) {
  return (
    <SanityVideo asset={video} mode='background' autoPlay muted loop playsInline preload='none' />
  )
}

export function DocumentedDispatcher({ media }: { media: Asset }) {
  return (
    <div style={{ position: 'relative', aspectRatio: '4 / 3', overflow: 'hidden' }}>
      <SanityImageOrVideo
        asset={media}
        fill
        sizes='(max-width: 768px) 100vw, 33vw'
        quality={85}
        image={{ quality: 90 }}
        video={{
          mode: 'background',
          poster: { quality: 75, sizes: '50vw', loading: 'lazy' },
        }}
      />
    </div>
  )
}

export function DocumentedLayout({ media }: { media: Asset }) {
  return (
    <article style={{ overflow: 'hidden', borderRadius: '0.75rem' }}>
      <div style={{ position: 'relative', aspectRatio: '4 / 3' }}>
        <SanityImageOrVideo
          asset={media}
          fill
          sizes='(max-width: 768px) 100vw, 33vw'
          video={{ mode: 'background' }}
        />
      </div>
      <div style={{ padding: '1rem' }}>
        <h3>Example title</h3>
        <p>Example description</p>
      </div>
    </article>
  )
}

export function DocumentedUrls({ image, video }: { image: ImageAsset; video: VideoAsset }) {
  const imageUrl = buildSanityImageUrl(image, { width: 1200, quality: 85 })
  const videoUrl = buildSanityVideoUrl(video)

  return (
    <>
      {imageUrl ? <a href={imageUrl}>Image URL</a> : null}
      {videoUrl ? <a href={videoUrl}>Video URL</a> : null}
    </>
  )
}

const publicUrlClient = createSanityClient({ projectId: 'example-project', dataset: 'production' })

export const documentedReferenceUrl = buildSanityImageUrl(
  { _type: 'reference', _ref: 'image-example-1200x800-jpg' },
  { client: publicUrlClient }
)
