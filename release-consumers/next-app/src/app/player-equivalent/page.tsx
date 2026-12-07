import { SanityVideo } from '@klnap/payload-storage-sanity/consumers/next'
import { fixedPosterUrl, videoAsset } from '../media/fixtures'

export default function EquivalentPlayerPage() {
  return (
    <main>
      <div style={{ position: 'relative', width: 'min(90vw, 640px)', aspectRatio: '4 / 3' }}>
        <SanityVideo
          asset={videoAsset}
          fill
          poster={fixedPosterUrl}
          preload='none'
          controls
          playsInline
          autoPlay={false}
          muted={false}
          loop={false}
        />
      </div>
    </main>
  )
}
