'use client'

import { Button } from '@payloadcms/ui'
import { type ComponentType, type CSSProperties, type ReactEventHandler, useState } from 'react'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { useMediaTranslation } from '../../useMediaTranslation'
import { DEFAULT_VIDEO_RATIO } from '../../videoDimensions'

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
  dimensions,
  fill,
  onLoadedMetadata,
  poster,
  preload = 'metadata',
  src,
}: {
  Player?: ComponentType<VideoPreviewPlayerProps>
  dimensions?: { width: number; height: number }
  fill?: boolean
  onLoadedMetadata?: ReactEventHandler<HTMLVideoElement>
  poster?: string
  preload?: 'none' | 'metadata' | 'auto'
  src?: string
}) {
  const mt = useMediaTranslation()
  const [measurement, setMeasurement] = useState<{ src: string; ratio: number }>()
  const [failedSrc, setFailedSrc] = useState<string>()
  const [retry, setRetry] = useState(0)
  const measuredRatio = measurement && measurement.src === src ? measurement.ratio : undefined
  const ratio =
    measuredRatio ?? (dimensions ? dimensions.width / dimensions.height : DEFAULT_VIDEO_RATIO)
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
      style={
        {
          '--pss-video-preview-ratio': ratio,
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
            {src ? mt(K.uploadVideoCannotPlay) : mt(K.uploadVideoSourceUnavailable)}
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
              {mt(K.uploadRetry)}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  )
}
