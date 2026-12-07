import { SanityImageOrVideo } from '@klnap/payload-storage-sanity/consumers/next'
import { imageAsset } from '../media/fixtures'

export default function ImageOnlyPage() {
  return (
    <main style={{ position: 'relative', width: 'min(90vw, 640px)', aspectRatio: '4 / 3' }}>
      <SanityImageOrVideo
        asset={imageAsset}
        fill
        sizes='(max-width: 640px) 90vw, 640px'
        quality={85}
      />
    </main>
  )
}
