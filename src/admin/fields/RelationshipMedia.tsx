'use client'

import { Thumbnail } from '@payloadcms/ui'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { AssetPreview } from '../upload/preview/AssetPreview'

export function RowPreview({ backdrop, children }: { backdrop?: string; children: ReactNode }) {
  return (
    <AssetPreview.ThumbnailSurface
      backdrop={backdrop}
      className='pss-upload-field-preview__thumbnail'
    >
      {children}
    </AssetPreview.ThumbnailSurface>
  )
}

export function RelationshipImagePreview({ src }: { src?: string }) {
  return src ? (
    <AssetPreview.Image alt='' decoding='async' loading='lazy' src={src} />
  ) : (
    <Thumbnail size='none' />
  )
}

export function RelationshipVideoPreview({
  hoverTarget,
  poster,
  showVideoIndicator,
  src,
}: {
  hoverTarget?: HTMLElement | null
  poster?: string
  showVideoIndicator: boolean
  src?: string
}) {
  const [preview, setPreview] = useState<'idle' | 'loading' | 'playing'>('idle')
  const frameRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // The native drag surface covers the thumbnail in sortable cards.
    const target = hoverTarget ?? frameRef.current
    if (!src || !target) return

    const start = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') setPreview('loading')
    }
    const stop = () => setPreview('idle')
    target.addEventListener('pointerenter', start)
    target.addEventListener('pointerleave', stop)
    return () => {
      target.removeEventListener('pointerenter', start)
      target.removeEventListener('pointerleave', stop)
    }
  }, [hoverTarget, src])

  return (
    <div className='pss-upload-field-preview__video-content' ref={frameRef}>
      <RelationshipImagePreview src={poster} />
      {src && preview !== 'idle' && (
        <AssetPreview.NativeVideo
          autoPlay
          className='pss-upload-field-preview__video'
          data-playing={preview === 'playing'}
          loop
          muted
          onError={() => setPreview('idle')}
          onPlaying={() => setPreview('playing')}
          playsInline
          src={src}
        />
      )}
      {showVideoIndicator && preview !== 'playing' && (
        <svg className='pss-upload-field-preview__play' fill='currentColor' viewBox='0 0 24 24'>
          <path d='M8 5.5v13l10-6.5z' />
        </svg>
      )}
    </div>
  )
}
