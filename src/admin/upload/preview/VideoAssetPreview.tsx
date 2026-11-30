'use client'

import { Button } from '@payloadcms/ui'
import { type ComponentType, type CSSProperties, type ReactEventHandler, useState } from 'react'
import { DEFAULT_VIDEO_RATIO } from '../../videoDimensions'
import type { VideoCropRect } from '../videoCropGeometry'

export type VideoPreviewCrop = {
  rect: VideoCropRect
  sourceWidth: number
  sourceHeight: number
}

export type VideoPreviewPlayerProps = {
  src: string
  poster?: string
  className?: string
  detachedControls?: boolean
  preload?: 'none' | 'metadata' | 'auto'
  onError?: ReactEventHandler<HTMLVideoElement>
  onLoadedMetadata?: ReactEventHandler<HTMLVideoElement>
}

export function VideoAssetPreview({
  Player,
  crop,
  dimensions,
  fill,
  onLoadedMetadata,
  poster,
  preload = 'metadata',
  src,
}: {
  Player?: ComponentType<VideoPreviewPlayerProps>
  crop?: VideoPreviewCrop
  dimensions?: { width: number; height: number }
  fill?: boolean
  onLoadedMetadata?: ReactEventHandler<HTMLVideoElement>
  poster?: string
  preload?: 'none' | 'metadata' | 'auto'
  src?: string
}) {
  const [measurement, setMeasurement] = useState<{ src: string; ratio: number }>()
  const [failedSrc, setFailedSrc] = useState<string>()
  const [retry, setRetry] = useState(0)
  const measuredRatio = measurement && measurement.src === src ? measurement.ratio : undefined
  const ratio = crop
    ? crop.rect.width / crop.rect.height
    : (measuredRatio ?? (dimensions ? dimensions.width / dimensions.height : DEFAULT_VIDEO_RATIO))
  const cropStyle = crop && {
    '--pss-video-crop-x': `${(-crop.rect.left / crop.rect.width) * 100}%`,
    '--pss-video-crop-y': `${(-crop.rect.top / crop.rect.height) * 100}%`,
    '--pss-video-crop-scale-x': crop.sourceWidth / crop.rect.width,
    '--pss-video-crop-scale-y': crop.sourceHeight / crop.rect.height,
  }
  const failed = src && failedSrc === src
  const props: VideoPreviewPlayerProps | undefined =
    src && !failed
      ? {
          className: 'pss-video-preview__player',
          onError: () => setFailedSrc(src),
          onLoadedMetadata: (event) => {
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

  return (
    <div
      className='pss-video-preview'
      data-preview-crop={Boolean(crop)}
      style={
        {
          '--pss-video-preview-ratio': ratio,
          ...cropStyle,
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
          <Player key={`${src}:${retry}`} {...props} detachedControls={fill} />
        ) : (
          <video key={`${src}:${retry}`} {...props} controls playsInline />
        )
      ) : (
        <div className='pss-video-preview__error' data-video-preview-error>
          <p className='pss-video-preview__message' role='status'>
            {src ? 'Could not play this video.' : 'Video source unavailable.'}
          </p>
          {src ? (
            <Button
              buttonStyle='secondary'
              margin={false}
              onClick={() => {
                setFailedSrc(undefined)
                setRetry((value) => value + 1)
              }}
              type='button'
            >
              Retry
            </Button>
          ) : null}
        </div>
      )}
    </div>
  )
}
