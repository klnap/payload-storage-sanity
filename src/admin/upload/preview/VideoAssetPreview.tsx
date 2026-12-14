'use client'

import { Button } from '@payloadcms/ui'
import {
  type ComponentType,
  type CSSProperties,
  type ReactEventHandler,
  Suspense,
  useState,
} from 'react'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaLoadBoundary } from '../../MediaLoadBoundary'
import { useMediaTranslation } from '../../useMediaTranslation'
import { DEFAULT_VIDEO_RATIO } from '../../videoDimensions'
import { posterPreviewLayout, videoCropInsets } from '../videoCropGeometry'
import { AssetPreview } from './AssetPreview'
import { AssetPreviewLoading, AssetPreviewMessage } from './AssetPreviewSpinner'
import type { DraftPosterCrop } from './useDraftVideoPoster'

export type VideoPreviewPlayerProps = {
  src: string
  poster?: string
  className?: string
  detachedControls?: boolean
  preload?: 'none' | 'metadata' | 'auto'
  onError?: ReactEventHandler<HTMLVideoElement>
  onPlay?: ReactEventHandler<HTMLVideoElement>
  onPause?: ReactEventHandler<HTMLVideoElement>
  onLoadedMetadata?: ReactEventHandler<HTMLVideoElement>
}

export function VideoAssetPreview({
  Player,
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
  Player?: ComponentType<VideoPreviewPlayerProps>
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
  const [measurement, setMeasurement] = useState<{ src: string; ratio: number }>()
  const [failedSrc, setFailedSrc] = useState<string>()
  const [readySrc, setReadySrc] = useState<string>()
  const [retry, setRetry] = useState(0)
  const [started, setStarted] = useState(false)
  const rect = draftCrop?.rect
  const measuredRatio = measurement && measurement.src === src ? measurement.ratio : undefined
  // Stored dimensions come first so the box never resizes when playback metadata arrives.
  const ratio = rect
    ? rect.width / rect.height
    : dimensions
      ? dimensions.width / dimensions.height
      : (measuredRatio ?? DEFAULT_VIDEO_RATIO)
  const layout =
    rect &&
    draftCrop &&
    posterPreviewLayout(rect, {
      width: draftCrop.sourceWidth,
      height: draftCrop.sourceHeight,
    })
  const failed = src && failedSrc === src
  const loading = Boolean(src && !failed && !poster && readySrc !== src)
  const props: VideoPreviewPlayerProps | undefined =
    src && !failed
      ? {
          className: 'pss-video-preview__player',
          onError: () => setFailedSrc(src),
          onPause,
          onPlay: (event) => {
            if (rect) setStarted(true)
            onPlay?.(event)
          },
          onLoadedMetadata: (event) => {
            setReadySrc(src)
            const { currentTarget } = event
            if (currentTarget.videoWidth > 0 && currentTarget.videoHeight > 0) {
              setMeasurement({ src, ratio: currentTarget.videoWidth / currentTarget.videoHeight })
            }
            onLoadedMetadata?.(event)
          },
          poster,
          preload,
          src,
        }
      : undefined

  const customPlayer = Player && props && (
    <Player key={`${src}:${retry}`} {...props} detachedControls={fill} />
  )

  return (
    <div
      className='pss-video-preview'
      data-draft-crop={rect && (started || !poster) ? true : undefined}
      data-themed-player={Player ? true : undefined}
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
                width: `min(100cqw, calc(100cqh * ${ratio}))`,
                height: `min(100cqh, calc(100cqw / ${ratio}))`,
              }),
        } as CSSProperties
      }
    >
      {props ? (
        Player ? (
          fill ? (
            customPlayer
          ) : (
            <MediaLoadBoundary
              fallback={<AssetPreview.NativeVideo {...props} controls playsInline />}
            >
              <Suspense fallback={poster ? <img alt='' slot='poster' src={poster} /> : null}>
                {customPlayer}
              </Suspense>
            </MediaLoadBoundary>
          )
        ) : (
          <AssetPreview.NativeVideo
            key={`${src}:${retry}`}
            {...props}
            controls
            crossOrigin={fill ? 'anonymous' : undefined}
            playsInline
          />
        )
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
      {props && draftFocal?.edited && <span aria-hidden='true' className='pss-video-draft-focal' />}
      {loading && !fill ? <AssetPreviewLoading label={mt(K.uploadVideoLoading)} /> : null}
    </div>
  )
}
