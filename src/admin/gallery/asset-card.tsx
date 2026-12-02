import { CheckboxInput, Link, Tooltip } from '@payloadcms/ui'
import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { FileTypeIcon } from '../file-type/FileTypeIcon'
import { useMediaTranslation } from '../useMediaTranslation'
import type { presentMedia } from './asset'
import { justifiedRatio, maxTileWidth, type TileSize, targetHeight, tileRatio } from './justified'

type Media = ReturnType<typeof presentMedia>
export type GalleryLayout = 'justified' | 'grid'

function FileArtwork({ extension, family }: Pick<Media, 'family'> & { extension?: string }) {
  return (
    <span className='pss-gallery-card__file'>
      <FileTypeIcon className='pss-gallery-card__file-icon' extension={extension} family={family} />
    </span>
  )
}

// The full name is shown, wrapped over as many lines as it needs.
function FileFooter({ className, label }: { className: string; label: string }) {
  return <span className={className}>{label}</span>
}

function Preview({
  extension,
  family,
  kind,
  lqip,
  src,
  onRatio,
}: Pick<Media, 'family' | 'kind' | 'lqip'> & {
  extension?: string
  src?: string
  onRatio?: (source: string, ratio: number) => void
}) {
  const mt = useMediaTranslation()
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const available = src && !failed
  return (
    <span
      aria-hidden='true'
      className={`pss-gallery-card__preview${available ? '' : ' pss-gallery-card__preview--unavailable'}`}
    >
      {available ? (
        <>
          {lqip && !loaded && (
            <img
              alt=''
              className='pss-gallery-card__image pss-gallery-card__image--placeholder'
              decoding='async'
              src={lqip}
            />
          )}
          <img
            alt=''
            className='pss-gallery-card__image'
            decoding='async'
            loading='lazy'
            onError={() => setFailed(true)}
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
              setLoaded(true)
              onRatio?.(src, naturalWidth / naturalHeight)
            }}
            src={src}
          />
        </>
      ) : kind === 'image' ? (
        <span className='pss-gallery-card__message'>{mt(K.galleryPreviewUnavailable)}</span>
      ) : kind === 'video' ? (
        <span className='pss-gallery-card__message'>{mt(K.galleryPosterUnavailable)}</span>
      ) : (
        <FileArtwork extension={extension} family={family} />
      )}
    </span>
  )
}

type Props = {
  media: Media
  layout: GalleryLayout
  href?: string
  onActivate?: () => void
  selection?: { checked: boolean; disabled: boolean; toggle: () => void }
  size?: TileSize
  previewing?: boolean
  onPreviewEnter?: () => void
  onPreviewLeave?: () => void
  onVideoRatio?: (source: string, ratio: number) => void
}

export function MediaCard({
  media,
  href,
  layout,
  onActivate,
  selection,
  size,
  previewing,
  onPreviewEnter,
  onPreviewLeave,
  onVideoRatio,
}: Props) {
  const mt = useMediaTranslation()
  const checkboxLabelId = useId()
  const [pointerOver, setPointerOver] = useState(false)
  const [actionFocused, setActionFocused] = useState(false)
  const [failedPreviewUrl, setFailedPreviewUrl] = useState<string>()
  const previewFailed = Boolean(media.videoUrl && failedPreviewUrl === media.videoUrl)
  const previewVideo = useRef<HTMLVideoElement>(null)
  const pendingSeekPlay = useRef<{ video: HTMLVideoElement; listener: () => void } | undefined>(
    undefined
  )
  const clearPreview = useCallback(() => {
    const pending = pendingSeekPlay.current
    if (pending) {
      pending.video.removeEventListener('seeked', pending.listener)
      pendingSeekPlay.current = undefined
    }
    previewVideo.current?.pause()
    previewVideo.current = null
  }, [])
  useLayoutEffect(() => {
    if (!previewing) clearPreview()
    return clearPreview
  }, [clearPreview, previewing])
  const isVideo = media.kind === 'video'
  const ratio =
    layout === 'justified' && !isVideo ? justifiedRatio(media.ratio) : tileRatio(media.ratio)
  // Files are identified without hover, so their filename is always visible.
  const name = media.format ? `${media.label}, ${media.format}` : media.label
  const stopPreview = () => {
    clearPreview()
    onPreviewLeave?.()
  }
  const content = (
    <>
      <Preview
        extension={media.extension}
        family={media.family}
        key={media.kind === 'video' ? media.poster : media.thumbnail}
        kind={media.kind}
        lqip={media.lqip}
        onRatio={onVideoRatio}
        src={media.kind === 'video' ? media.poster : media.thumbnail}
      />
      {media.kind === 'video' && previewing && !previewFailed && media.videoUrl ? (
        <video
          aria-hidden='true'
          className='pss-gallery-card__video-preview'
          key={media.videoUrl}
          loop
          muted
          onError={() => setFailedPreviewUrl(media.videoUrl)}
          onLoadedMetadata={(event) => {
            const video = event.currentTarget
            if (!media.videoUrl || video.getAttribute('src') !== media.videoUrl) return
            onVideoRatio?.(media.videoUrl, video.videoWidth / video.videoHeight)
            previewVideo.current = video
            const play = () => {
              if (
                !video.isConnected ||
                previewVideo.current !== video ||
                !previewing ||
                video.getAttribute('src') !== media.videoUrl
              )
                return
              if (pendingSeekPlay.current?.video === video) pendingSeekPlay.current = undefined
              void video.play().catch(() => {
                if (video.isConnected && previewVideo.current === video && previewing) {
                  setFailedPreviewUrl(media.videoUrl)
                }
              })
            }
            if (media.posterTimestamp && Number.isFinite(video.duration)) {
              try {
                const seek = Math.min(media.posterTimestamp, Math.max(0, video.duration - 0.1))
                if (seek > 0.05) {
                  const listener = () => {
                    video.removeEventListener('seeked', listener)
                    if (pendingSeekPlay.current?.video === video) {
                      pendingSeekPlay.current = undefined
                    }
                    play()
                  }
                  pendingSeekPlay.current = { video, listener }
                  video.addEventListener('seeked', listener, { once: true })
                  video.currentTime = seek
                } else play()
              } catch {}
            } else play()
          }}
          playsInline
          poster={media.poster}
          preload='metadata'
          src={media.videoUrl}
        />
      ) : null}
      {media.kind === 'video' ? (
        <span aria-hidden='true' className='pss-gallery-card__play-indicator'>
          <svg className='pss-gallery-card__play-icon' fill='currentColor' viewBox='0 0 24 24'>
            <path d='M8 5.5v13l10-6.5z' />
          </svg>
        </span>
      ) : media.kind !== 'image' ? (
        <FileFooter className='pss-gallery-card__footer' label={media.label} />
      ) : null}
    </>
  )

  return (
    <li
      className={`pss-gallery-card${layout === 'grid' ? ' pss-gallery-card--grid' : ''}${selection?.checked ? ' pss-gallery-card--selected' : ''}${layout === 'justified' && !size ? ' pss-gallery-card--unsized' : ''}`}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') setPointerOver(true)
        if (event.pointerType !== 'touch') onPreviewEnter?.()
      }}
      onPointerLeave={() => {
        setPointerOver(false)
        stopPreview()
      }}
      style={
        layout === 'justified'
          ? {
              width: size?.width ?? Math.min(maxTileWidth, targetHeight * ratio),
              aspectRatio: ratio,
            }
          : undefined
      }
    >
      {href ? (
        <Link
          aria-label={mt(K.galleryEditAsset, { name })}
          className='pss-gallery-card__action'
          href={href}
          prefetch={false}
          onBlur={() => setActionFocused(false)}
          onFocus={() => setActionFocused(true)}
        >
          {content}
        </Link>
      ) : onActivate ? (
        <button
          aria-label={mt(K.galleryChooseAsset, { name })}
          className='pss-gallery-card__action'
          onBlur={() => setActionFocused(false)}
          onClick={onActivate}
          onFocus={() => setActionFocused(true)}
          type='button'
        >
          {content}
        </button>
      ) : (
        <span className='pss-gallery-card__action'>{content}</span>
      )}
      <Tooltip
        className='pss-gallery-card__tooltip'
        delay={400}
        show={pointerOver || actionFocused}
        staticPositioning
      >
        {media.label}
      </Tooltip>
      {selection && (
        <CheckboxInput
          checked={selection.checked}
          className={`pss-gallery-card__checkbox${selection.disabled ? ' pss-gallery-card__checkbox--disabled' : ''}`}
          id={checkboxLabelId}
          Label={
            <span className='pss-gallery-visually-hidden' id={`${checkboxLabelId}-label`}>
              {selection.disabled
                ? mt(K.galleryLockedAsset, { name: media.label })
                : mt(K.gallerySelectAsset, { name: media.label })}
            </span>
          }
          name={`${checkboxLabelId}-label`}
          onToggle={selection.toggle}
          readOnly={selection.disabled}
        />
      )}
    </li>
  )
}
