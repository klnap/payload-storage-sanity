import {
  SanityImage,
  SanityImageOrVideo,
  SanityVideo,
} from '@klnap/payload-storage-sanity/consumers/next'
import Instaplay from 'player.style/instaplay/react'
import { readPlaygroundMedia } from './media'

type PlaygroundDocument = {
  imageForRenderer?: unknown
  videoForRenderer?: unknown
  image?: unknown
  video?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export const dynamic = 'force-dynamic'

async function getPlayground(): Promise<PlaygroundDocument> {
  const origin = process.env.PAYLOAD_SERVER_URL ?? 'http://127.0.0.1:4700'
  const url = new URL('/api/globals/frontend-playground?depth=1&locale=en', origin)

  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error(`Payload returned ${response.status}`)

  const value: unknown = await response.json()
  if (!isRecord(value)) throw new Error('Payload returned an invalid playground document')
  return {
    imageForRenderer: value.imageForRenderer,
    videoForRenderer: value.videoForRenderer,
    image: value.image,
    video: value.video,
  }
}

export default async function HomePage() {
  const processingLabel =
    process.env.PAYLOAD_SANITY_PROCESSING === 'server' ? 'Server processing' : 'Browser processing'
  let playground: PlaygroundDocument | null = null
  let unavailable = false

  try {
    playground = await getPlayground()
  } catch {
    unavailable = true
  }

  const { image, video } = readPlaygroundMedia(playground)
  const poster = {
    loading: 'eager',
    sizes: '(max-width: 1088px) calc(100vw - 48px), 1040px',
  } as const
  const imageWidth =
    image?.width && image.height
      ? Math.min(image.width, (680 * image.width) / image.height)
      : undefined

  return (
    <main className='page'>
      <header className='intro'>
        <h1>{processingLabel}</h1>
        <a
          href={
            new URL(
              '/admin/globals/frontend-playground',
              process.env.PAYLOAD_SERVER_URL ?? 'http://127.0.0.1:4700'
            ).href
          }
        >
          Edit media in Payload
        </a>
      </header>

      {unavailable ? (
        <section className='empty-state' role='status'>
          <h2>Payload is not available</h2>
          <p>
            Start the Payload sandbox with <code>bun run dev</code>, then refresh this page.
          </p>
        </section>
      ) : !playground ? (
        <section className='empty-state' role='status'>
          <h2>Frontend Playground global is not available</h2>
          <p>Open Payload and choose an image and a video.</p>
        </section>
      ) : (
        <div className='showcase'>
          <section className='showcase-card'>
            <div className='section-heading'>
              <h2>Image</h2>
            </div>
            {image ? (
              <SanityImage
                asset={image}
                className='content-image'
                style={{ width: imageWidth }}
                sizes={imageWidth ? `min(100vw, ${Math.ceil(imageWidth)}px)` : '100vw'}
              />
            ) : (
              <div className='missing-media'>Select an image in Payload</div>
            )}
          </section>

          <section className='showcase-card'>
            <div className='section-heading'>
              <h2>Image background</h2>
            </div>
            <div className='hero-frame image-background'>
              {image ? (
                <>
                  <SanityImageOrVideo asset={image} fill sizes='(max-width: 760px) 100vw, 1100px' />
                  <p className='background-caption'>Text over a background image</p>
                </>
              ) : (
                <div className='missing-media'>Select an image in Payload</div>
              )}
            </div>
          </section>

          <section className='showcase-card'>
            <div className='section-heading'>
              <h2>Video background</h2>
            </div>
            <div className='hero-frame video-background'>
              {video ? (
                <>
                  <SanityImageOrVideo
                    asset={video}
                    fill
                    sizes='(max-width: 760px) 100vw, 1100px'
                    video={{
                      'aria-label': 'Background video preview',
                      autoPlay: true,
                      className: 'background-player',
                      loop: true,
                      mode: 'background',
                      muted: true,
                      objectFit: 'cover',
                      playsInline: true,
                      poster,
                      preload: 'metadata',
                    }}
                  />
                  <p className='background-caption'>Text over a background video</p>
                </>
              ) : (
                <div className='missing-media'>Select a video in Payload</div>
              )}
            </div>
          </section>

          <section className='showcase-card player-card'>
            <div className='section-heading'>
              <h2>Video player</h2>
            </div>
            {video ? (
              <SanityVideo
                asset={video}
                controls
                playsInline
                poster={poster}
                preload='metadata'
                theme={Instaplay}
              />
            ) : (
              <div className='missing-media'>Select a video in Payload</div>
            )}
          </section>
        </div>
      )}
    </main>
  )
}
