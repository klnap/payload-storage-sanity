import { SanityImageOrVideo, SanityVideo } from '@klnap/payload-storage-sanity/consumers/next'
import { imageAsset, videoAsset } from './fixtures'

const box = {
  position: 'relative' as const,
  width: 320,
  height: 240,
  overflow: 'hidden',
  background: '#202020',
}

export default function MediaPage() {
  return (
    <main
      style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 320px)', gap: 24, padding: 24 }}
    >
      <section>
        <h2>Image branch</h2>
        <div data-testid='image-card' style={box}>
          <SanityImageOrVideo asset={imageAsset} fill sizes='320px' quality={85} />
        </div>
      </section>

      <section>
        <h2>BackgroundPlayer with managed poster before playback</h2>
        <div data-testid='background-paused' style={box}>
          <SanityImageOrVideo
            asset={videoAsset}
            fill
            sizes='320px'
            quality={85}
            video={{
              mode: 'background',
              autoPlay: false,
              poster: { sizes: '320px', quality: 75 },
            }}
          />
        </div>
      </section>

      <section>
        <h2>Ordinary player with controls and managed poster</h2>
        <div data-testid='player' style={box}>
          <SanityVideo asset={videoAsset} fill poster={{ sizes: '320px', quality: 80 }} />
        </div>
      </section>

      <section>
        <h2>Ordinary player without controls and managed poster</h2>
        <div data-testid='player-no-controls' style={box}>
          <SanityVideo
            asset={videoAsset}
            fill
            controls={false}
            poster={{ sizes: '320px', quality: 80 }}
          />
        </div>
      </section>

      <section>
        <h2>Background card with application-owned overlay</h2>
        <article
          data-testid='overlay-card'
          style={{ ...box, height: 400, isolation: 'isolate', borderRadius: 16 }}
        >
          <div style={{ position: 'absolute', inset: 0, zIndex: 0 }}>
            <SanityImageOrVideo
              asset={videoAsset}
              fill
              sizes='320px'
              video={{ mode: 'background', autoPlay: false }}
            />
          </div>
          <div
            data-testid='card-gradient'
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 1,
              background: 'linear-gradient(transparent, #000)',
            }}
          />
          <div style={{ position: 'absolute', bottom: 0, zIndex: 2, color: 'white', padding: 16 }}>
            <h3 data-testid='card-title'>Synthetic event card</h3>
            <p data-testid='card-description'>Content remains application-owned.</p>
            <button type='button' data-testid='card-action'>
              Open event
            </button>
          </div>
        </article>
      </section>
    </main>
  )
}
