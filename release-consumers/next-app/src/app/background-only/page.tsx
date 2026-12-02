import { SanityVideo } from '@klnap/payload-storage-sanity/consumers/next'
import { videoAsset } from '../media/fixtures'

export default function BackgroundOnlyPage() {
  return (
    <main style={{ display: 'grid', gap: 24 }}>
      <div
        data-testid='background-autoplay'
        style={{ position: 'relative', width: 'min(90vw, 640px)', aspectRatio: '4 / 3' }}
      >
        <SanityVideo
          asset={videoAsset}
          mode='background'
          fill
          poster={{ sizes: '(max-width: 640px) 90vw, 640px', quality: 80 }}
        />
      </div>
    </main>
  )
}
