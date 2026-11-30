import { type Asset, SanityImage, SanityVideo } from '@klnap/payload-storage-sanity/consumers/next'

type PlaygroundDocument = {
  image?: Asset | number | string | null
  video?: Asset | number | string | null
}

export const dynamic = 'force-dynamic'

async function getPlayground(): Promise<PlaygroundDocument> {
  const origin = process.env.PAYLOAD_SERVER_URL ?? 'http://127.0.0.1:4700'
  const url = new URL('/api/globals/frontend-playground?depth=1&locale=en', origin)

  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error(`Payload returned ${response.status}`)

  return (await response.json()) as PlaygroundDocument
}

export default async function HomePage() {
  let playground: PlaygroundDocument | null = null
  let unavailable = false

  try {
    playground = await getPlayground()
  } catch {
    unavailable = true
  }

  const image =
    typeof playground?.image === 'object' && playground.image?.mimeType?.startsWith('image/')
      ? playground.image
      : null
  const video =
    typeof playground?.video === 'object' && playground.video?.mimeType?.startsWith('video/')
      ? playground.video
      : null

  return (
    <main className='page'>
      <header className='intro'>
        <h1>Frontend Playground</h1>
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
                sizes='(max-width: 760px) 100vw, 1100px'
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
                  <SanityImage asset={image} fill sizes='(max-width: 760px) 100vw, 1100px' />
                  <p className='image-background-caption'>Text over a background image</p>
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
                <SanityVideo
                  asset={video}
                  aria-label='Background video preview'
                  autoPlay
                  className='background-player'
                  loop
                  muted
                  objectFit='cover'
                  playsInline
                  preload='metadata'
                />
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
                className='video-player'
                controls
                playsInline
                preload='metadata'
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
