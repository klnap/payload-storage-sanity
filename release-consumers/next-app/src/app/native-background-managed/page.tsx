import { NativeManagedBackground } from './native/NativeManagedBackground'
import { videoAsset } from '../media/fixtures'

export default function NativeManagedBackgroundPage() {
  return (
    <main>
      <div style={{ position: 'relative', width: 'min(90vw, 640px)', aspectRatio: '4 / 3' }}>
        <NativeManagedBackground asset={videoAsset} />
      </div>
    </main>
  )
}
