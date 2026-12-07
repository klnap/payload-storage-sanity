import { NativeBackground } from './native/NativeBackground'
import { videoAsset } from '../media/fixtures'

export default function NativeBackgroundPage() {
  return (
    <main style={{ position: 'relative', width: 'min(90vw, 640px)', aspectRatio: '4 / 3' }}>
      <NativeBackground asset={videoAsset} />
    </main>
  )
}
