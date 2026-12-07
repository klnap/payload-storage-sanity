import { NativePlayer } from './native/NativePlayer'
import { videoAsset } from '../media/fixtures'

export default function NativePlayerPage() {
  return (
    <main style={{ position: 'relative', width: 'min(90vw, 640px)', aspectRatio: '4 / 3' }}>
      <NativePlayer asset={videoAsset} />
    </main>
  )
}
