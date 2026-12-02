import { imageAsset } from '../media/fixtures'
import { NativeImage } from './native/NativeImage'

export default function NativeImagePage() {
  const src = typeof imageAsset.url === 'string' ? imageAsset.url : ''
  const alt = typeof imageAsset.alt === 'string' ? imageAsset.alt : ''
  return (
    <main style={{ position: 'relative', width: 'min(90vw, 640px)', aspectRatio: '4 / 3' }}>
      <NativeImage src={src} alt={alt} focalX={imageAsset.focalX} focalY={imageAsset.focalY} />
    </main>
  )
}
