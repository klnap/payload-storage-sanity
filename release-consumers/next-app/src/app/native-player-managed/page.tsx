import { NativeManagedPlayer } from './native/NativeManagedPlayer'
import { videoAsset } from '../media/fixtures'

export default function NativeManagedPlayerPage() {
  return (
    <main>
      <div style={{ position: 'relative', width: 'min(90vw, 640px)', aspectRatio: '4 / 3' }}>
        <NativeManagedPlayer asset={videoAsset} />
      </div>
    </main>
  )
}
