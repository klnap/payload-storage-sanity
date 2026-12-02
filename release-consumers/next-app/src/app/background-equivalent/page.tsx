import { SanityVideo } from '@klnap/payload-storage-sanity/consumers/next'
import { fixedPosterUrl, videoAsset } from '../media/fixtures'

export default function EquivalentBackgroundPage() {
  return (
    <main>
      <div style={{ position: 'relative', width: 'min(90vw, 640px)', aspectRatio: '4 / 3' }}>
        <SanityVideo
          asset={videoAsset}
          mode='background'
          fill
          poster={fixedPosterUrl}
          preload='none'
        />
      </div>
    </main>
  )
}
