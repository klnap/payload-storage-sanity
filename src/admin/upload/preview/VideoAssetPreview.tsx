'use client'

import { Button } from '@payloadcms/ui'
import { type CSSProperties, lazy, type ReactEventHandler, Suspense, useState } from 'react'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaLoadBoundary } from '../../MediaLoadBoundary'
import { useMediaTranslation } from '../../useMediaTranslation'
import { DEFAULT_VIDEO_RATIO } from '../../videoDimensions'
import { posterPreviewLayout, videoCropInsets } from '../videoCropGeometry'
import { AssetPreviewLoading, AssetPreviewMessage } from './AssetPreviewSpinner'
import type { DraftPosterCrop } from './useDraftVideoPoster'

const YouTubeVideoPreview = lazy(() =>
  import('./YouTubeVideoPreview').then(({ YouTubeVideoPreview }) => ({
    default: YouTubeVideoPreview,
  }))
)

export function VideoAssetPreview({
  dimensions,
  draftCrop,
  draftFocal,
  fill,
  onLoadedMetadata,
  onPause,
  onPlay,
  poster,
  preload = 'metadata',
  src,
}: {
  dimensions?: { width: number; height: number }
  draftCrop?: DraftPosterCrop
  draftFocal?: { x: number; y: number; edited: boolean }
  fill?: boolean
  onLoadedMetadata?: ReactEventHandler<HTMLVideoElement>
  onPause?: ReactEventHandler<HTMLVideoElement>
  onPlay?: ReactEventHandler<HTMLVideoElement>
  poster?: string
  preload?: 'none' | 'metadata' | 'auto'
  src?: string
}) {
  const mt = useMediaTranslation()
  const [measurement, setMeasurement] = useState<{ src: string; width: number; height: number }>()
  const [failedSrc, setFailedSrc] = useState<string>()
  const [readySrc, setReadySrc] = useState<string>()
  const [retry, setRetry] = useState(0)
  const [started, setStarted] = useState(false)
  const rect = draftCrop?.rect
  // Keep the stored size stable when playback metadata arrives.
  const size = rect ?? dimensions ?? (measurement?.src === src ? measurement : undefined)
  const ratio = size ? size.width / size.height : DEFAULT_VIDEO_RATIO
  const layout =
    rect &&
    draftCrop &&
    posterPreviewLayout(rect, {
      width: draftCrop.sourceWidth,
      height: draftCrop.sourceHeight,
    })
  const failed = src && failedSrc === src
  const loading = Boolean(src && !failed && !poster && readySrc !== src)
  const playable = src && !failed

  return (
    <div
      className='pss-video-preview'
      data-draft-crop={rect && (started || !poster) ? true : undefined}
      style={
        {
          '--pss-video-preview-ratio': ratio,
          ...(rect &&
            draftCrop && {
              '--pss-video-crop': `inset(${videoCropInsets(
                rect,
                draftCrop.sourceWidth,
                draftCrop.sourceHeight
              )
                .map((inset) => `${inset}%`)
                .join(' ')})`,
            }),
          ...(layout && {
            '--pss-video-crop-left': `${layout.left}%`,
            '--pss-video-crop-top': `${layout.top}%`,
            '--pss-video-crop-scale-x': layout.width / 100,
            '--pss-video-crop-scale-y': layout.height / 100,
          }),
          ...(draftFocal && {
            '--pss-video-focal-x': `${draftFocal.x}%`,
            '--pss-video-focal-y': `${draftFocal.y}%`,
          }),
          ...(fill
            ? { width: '100%', height: '100%' }
            : {
                maxWidth: size?.width,
                maxHeight: size?.height,
                width: `min(100cqw, calc(100cqh * ${ratio}))`,
                height: `min(100cqh, calc(100cqw / ${ratio}))`,
              }),
        } as CSSProperties & { '--pss-video-preview-ratio': number }
      }
    >
      {playable ? (
        <MediaLoadBoundary
          key={`${src}:${retry}`}
          fallback={
            <div className='pss-video-preview__error' data-video-preview-error>
              <AssetPreviewMessage>{mt(K.uploadVideoCannotPlay)}</AssetPreviewMessage>
            </div>
          }
        >
          <Suspense fallback={poster ? <img alt='' slot='poster' src={poster} /> : null}>
            <YouTubeVideoPreview
              detachedControls={fill}
              src={src}
              poster={poster}
              preload={preload}
              onError={() => setFailedSrc(src)}
              onPause={onPause}
              onPlay={(event) => {
                if (rect) setStarted(true)
                onPlay?.(event)
              }}
              onLoadedMetadata={(event) => {
                setReadySrc(src)
                const { videoWidth, videoHeight } = event.currentTarget
                if (videoWidth > 0 && videoHeight > 0) {
                  setMeasurement({ src, width: videoWidth, height: videoHeight })
                }
                onLoadedMetadata?.(event)
              }}
            />
          </Suspense>
          {loading && !fill ? <AssetPreviewLoading label={mt(K.uploadVideoLoading)} /> : null}
        </MediaLoadBoundary>
      ) : (
        <div className='pss-video-preview__error' data-video-preview-error>
          <AssetPreviewMessage>
            {src ? mt(K.uploadVideoCannotPlay) : mt(K.uploadVideoSourceUnavailable)}
          </AssetPreviewMessage>
          {src ? (
            <Button
              buttonStyle='secondary'
              margin={false}
              onClick={() => {
                setFailedSrc(undefined)
                setStarted(false)
                setRetry((value) => value + 1)
              }}
              type='button'
            >
              {mt(K.uploadRetry)}
            </Button>
          ) : null}
        </div>
      )}
      {playable && draftFocal?.edited && (
        <span aria-hidden='true' className='pss-video-draft-focal' />
      )}
    </div>
  )
}
