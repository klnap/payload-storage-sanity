'use client'

import type { UploadEdits } from 'payload'
import { useEffect, useRef, useState } from 'react'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { useMediaTranslation } from '../../useMediaTranslation'
import { AssetPreview } from './AssetPreview'
import { AssetPreviewLoading, AssetPreviewMessage } from './AssetPreviewSpinner'

export function shouldShowBlurPlaceholder(loading: boolean, failed: boolean): boolean {
  return loading && !failed
}

export function resolveCropRect(
  crop: UploadEdits['crop'] | undefined,
  sourceWidth: number,
  sourceHeight: number
) {
  if (!crop || sourceWidth <= 0 || sourceHeight <= 0) return undefined
  const scaleX = crop.unit === 'px' ? 1 : sourceWidth / 100
  const scaleY = crop.unit === 'px' ? 1 : sourceHeight / 100
  const left = Math.max(0, Math.min(sourceWidth - 1, Math.round(crop.x * scaleX)))
  const top = Math.max(0, Math.min(sourceHeight - 1, Math.round(crop.y * scaleY)))
  const width = Math.max(1, Math.min(sourceWidth - left, Math.round(crop.width * scaleX)))
  const height = Math.max(1, Math.min(sourceHeight - top, Math.round(crop.height * scaleY)))
  return { left, top, width, height }
}

type ImagePreviewCrop = NonNullable<ReturnType<typeof resolveCropRect>> & {
  sourceWidth: number
  sourceHeight: number
}

export function ImageAssetPreview({
  alt,
  crop,
  height,
  lqip,
  src,
  width,
}: {
  alt: string
  crop?: ImagePreviewCrop
  height?: number
  lqip?: string
  src?: string
  width?: number
}) {
  const mt = useMediaTranslation()
  const [failed, setFailed] = useState(false)
  const [displayedSrc, setDisplayedSrc] = useState(src)
  const [loadedSrc, setLoadedSrc] = useState<string>()
  const imageRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const image = imageRef.current
    if (displayedSrc && image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0) {
      setLoadedSrc(displayedSrc)
    }
  }, [displayedSrc])

  useEffect(() => {
    if (!src || src === displayedSrc) return

    const nextImage = new Image()
    setFailed(false)
    nextImage.onload = () => {
      setDisplayedSrc(src)
      setLoadedSrc(src)
      setFailed(false)
    }
    nextImage.onerror = () => setFailed(true)
    nextImage.src = src

    return () => {
      nextImage.onload = null
      nextImage.onerror = null
    }
  }, [displayedSrc, src])
  const loading = Boolean(src && loadedSrc !== src && !failed)
  const showBlur = !loadedSrc && lqip && shouldShowBlurPlaceholder(loading, failed)

  const knownRatio = !crop && width && height ? width / height : undefined

  return (
    <>
      {displayedSrc && !failed ? (
        <div
          className={crop ? 'pss-image-preview-crop' : 'pss-image-preview-frame'}
          style={
            crop
              ? {
                  aspectRatio: crop.width / crop.height,
                  width: `min(100cqw, calc(100cqh * ${crop.width / crop.height}))`,
                }
              : knownRatio
                ? {
                    // The placeholder must cover only the area the image will occupy.
                    aspectRatio: knownRatio,
                    width: `min(100cqw, calc(100cqh * ${knownRatio}))`,
                    height: 'auto',
                  }
                : undefined
          }
        >
          {showBlur ? (
            <AssetPreview.Image
              alt=''
              aria-hidden='true'
              className='pss-image-preview-blur'
              src={lqip}
            />
          ) : null}
          {/* Height and width auto keep the intrinsic ratio inside the padded area; no aspect box can overflow it. */}
          <AssetPreview.Image
            alt={alt}
            className={`pss-image-preview-image${!loading && loadedSrc === displayedSrc ? ' pss-image-preview-image--visible' : ''}`}
            decoding='async'
            height={height}
            loading='eager'
            onError={() => {
              if (displayedSrc === src) setFailed(true)
            }}
            onLoad={() => {
              setLoadedSrc(displayedSrc)
              setFailed(false)
            }}
            ref={imageRef}
            src={displayedSrc}
            style={
              knownRatio
                ? { width: '100%', height: '100%', maxWidth: 'none', maxHeight: 'none' }
                : crop
                  ? {
                      position: 'absolute',
                      top: `${(-crop.top / crop.height) * 100}%`,
                      left: `${(-crop.left / crop.width) * 100}%`,
                      width: `${(crop.sourceWidth / crop.width) * 100}%`,
                      height: `${(crop.sourceHeight / crop.height) * 100}%`,
                      maxWidth: 'none',
                      maxHeight: 'none',
                    }
                  : undefined
            }
            width={width}
          />
        </div>
      ) : failed || !displayedSrc ? (
        <AssetPreviewMessage>{mt(K.uploadImageUnavailable)}</AssetPreviewMessage>
      ) : null}
      {loading && !showBlur ? <AssetPreviewLoading label={mt(K.uploadImageLoading)} /> : null}
    </>
  )
}
