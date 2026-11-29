import { Button } from '@base-ui/react/button'
import { Tooltip } from '@base-ui/react/tooltip'
import { CheckboxInput, Link } from '@payloadcms/ui'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { tv } from 'tailwind-variants/lite'
import { FileTypeIcon } from '../file-type/FileTypeIcon'
import { justifiedRatio, maxTileWidth, type TileSize, targetHeight, tileRatio } from './justified'
import type { presentMedia } from './media'

type Media = ReturnType<typeof presentMedia>
export type GalleryLayout = 'justified' | 'grid'

const reveal =
  'kmg:pointer-fine:opacity-0 kmg:group-hover/card:opacity-100 kmg:group-focus-within/card:opacity-100 kmg:motion-safe:transition-opacity'

const card = tv({
  slots: {
    tile: 'kmg:group/card kmg:relative kmg:box-border kmg:min-w-0',
    action:
      'kmg:relative kmg:block kmg:size-full kmg:cursor-pointer kmg:overflow-hidden kmg:border-0 kmg:bg-transparent kmg:p-0 kmg:text-inherit kmg:no-underline kmg:focus-visible:outline-2 kmg:focus-visible:-outline-offset-2 kmg:focus-visible:outline-(--theme-elevation-700)',
    tooltip:
      'kmg:max-w-sm kmg:rounded-sm kmg:bg-(--theme-elevation-900) kmg:px-3 kmg:py-1.5 kmg:text-sm kmg:wrap-break-word kmg:text-(--theme-elevation-0)',
    footer:
      'kmg:pointer-events-none kmg:absolute kmg:inset-x-0 kmg:bottom-0 kmg:block kmg:px-2 kmg:pb-1.5 kmg:text-xs kmg:break-all kmg:font-medium kmg:text-(--theme-elevation-800)',
    checkbox: [
      'kmg:absolute kmg:start-1 kmg:top-1 kmg:grid kmg:size-7 kmg:max-w-[80%] kmg:place-items-center kmg:text-white kmg:outline-offset-1 kmg:focus-visible:outline-2',
      reveal,
    ],
  },
  variants: {
    layout: {
      justified: {},
      grid: { tile: 'kmg:aspect-[4/3]' },
    },
    selected: {
      true: {
        tile: 'kmg:after:pointer-events-none kmg:after:absolute kmg:after:inset-0 kmg:after:border-2 kmg:after:border-solid kmg:after:border-white',
      },
    },
    disabled: {
      true: { checkbox: 'kmg:cursor-not-allowed kmg:text-white/60' },
      false: { checkbox: 'kmg:cursor-pointer' },
    },
  },
})

const preview = tv({
  slots: {
    frame: 'kmg:absolute kmg:inset-0 kmg:grid kmg:place-items-center',
    image: 'kmg:absolute kmg:inset-0 kmg:block kmg:size-full',
    message: 'kmg:max-w-full kmg:truncate kmg:px-1 kmg:text-xs kmg:text-(--theme-elevation-800)',
    // Bottom padding keeps the artwork centred above the filename footer.
    file: 'kmg:grid kmg:justify-items-center kmg:gap-2 kmg:px-3 kmg:pb-9 kmg:text-(--theme-elevation-600)',
    fileIcon: 'kmg:size-24',
    fileFormat:
      'kmg:max-w-full kmg:truncate kmg:text-xs kmg:font-medium kmg:text-(--theme-elevation-800)',
  },
  variants: {
    fit: {
      cover: { image: 'kmg:object-cover' },
      contain: { image: 'kmg:object-contain' },
    },
    status: {
      available: {},
      unavailable: { frame: 'kmg:bg-(--theme-elevation-100)' },
    },
  },
})

function FileArtwork({ extension, family }: Pick<Media, 'family'> & { extension?: string }) {
  const styles = preview()

  return (
    <span className={styles.file()}>
      <FileTypeIcon className={styles.fileIcon()} extension={extension} family={family} />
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
  fit,
  kind,
  lqip,
  src,
}: Pick<Media, 'family' | 'kind' | 'lqip'> & {
  extension?: string
  fit: 'cover' | 'contain'
  src?: string
}) {
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const available = src && !failed
  const styles = preview({ fit, status: available ? 'available' : 'unavailable' })

  return (
    <span aria-hidden='true' className={styles.frame()}>
      {available ? (
        <>
          {lqip && !loaded && (
            <img
              alt=''
              className={`${styles.image()} kmg:scale-105 kmg:blur-xl`}
              decoding='async'
              src={lqip}
            />
          )}
          <img
            alt=''
            className={styles.image()}
            decoding='async'
            loading='lazy'
            onError={() => setFailed(true)}
            onLoad={() => setLoaded(true)}
            src={src}
          />
        </>
      ) : kind === 'image' ? (
        <span className={styles.message()}>Preview unavailable</span>
      ) : kind === 'video' ? (
        <span className={styles.message()}>Video poster unavailable</span>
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
}: Props) {
  const checkboxLabelId = useId()
  const [hoverPreviewAllowed, setHoverPreviewAllowed] = useState(false)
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
  useEffect(() => {
    const hover = window.matchMedia('(hover: hover) and (pointer: fine)')
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setHoverPreviewAllowed(hover.matches && !reduced.matches)
    update()
    hover.addEventListener('change', update)
    reduced.addEventListener('change', update)
    return () => {
      clearPreview()
      hover.removeEventListener('change', update)
      reduced.removeEventListener('change', update)
    }
  }, [clearPreview])
  useLayoutEffect(() => {
    if (!previewing) clearPreview()
    return clearPreview
  }, [clearPreview, previewing])
  const styles = card({ layout, selected: selection?.checked, disabled: selection?.disabled })
  const ratio = layout === 'justified' ? justifiedRatio(media.ratio) : tileRatio(media.ratio)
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
        fit='cover'
        key={media.kind === 'video' ? media.poster : media.thumbnail}
        kind={media.kind}
        lqip={media.lqip}
        src={media.kind === 'video' ? media.poster : media.thumbnail}
      />
      {media.kind === 'video' &&
      previewing &&
      hoverPreviewAllowed &&
      !previewFailed &&
      media.videoUrl ? (
        <video
          aria-hidden='true'
          className='kmg:absolute kmg:inset-0 kmg:z-[1] kmg:size-full kmg:object-cover'
          key={media.videoUrl}
          loop
          muted
          onError={() => setFailedPreviewUrl(media.videoUrl)}
          onLoadedMetadata={(event) => {
            const video = event.currentTarget
            if (video.getAttribute('src') !== media.videoUrl) return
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
        <span
          aria-hidden='true'
          className='kmg:pointer-events-none kmg:absolute kmg:inset-0 kmg:z-[2] kmg:grid kmg:place-items-center kmg:opacity-100 kmg:transition-opacity kmg:group-hover/card:opacity-0'
        >
          <svg
            className='kmg:size-12 kmg:rounded-full kmg:bg-black/65 kmg:p-3 kmg:text-white kmg:shadow'
            fill='currentColor'
            viewBox='0 0 24 24'
          >
            <path d='M8 5.5v13l10-6.5z' />
          </svg>
        </span>
      ) : media.kind !== 'image' ? (
        <FileFooter className={styles.footer()} label={media.label} />
      ) : null}
    </>
  )

  return (
    <li
      className={styles.tile({
        class: layout === 'justified' && !size ? 'kmg:max-w-[85%]' : undefined,
      })}
      onPointerEnter={hoverPreviewAllowed ? onPreviewEnter : undefined}
      onPointerLeave={stopPreview}
      style={
        layout === 'justified'
          ? {
              width: size?.width ?? Math.min(maxTileWidth, targetHeight * ratio),
              aspectRatio: ratio,
            }
          : undefined
      }
    >
      <Tooltip.Root>
        <Tooltip.Trigger
          delay={400}
          render={
            href ? (
              <Link
                aria-label={`Edit ${name}`}
                className={styles.action()}
                href={href}
                prefetch={false}
              />
            ) : onActivate ? (
              <Button
                aria-label={`Choose ${name}`}
                className={styles.action()}
                onClick={onActivate}
                type='button'
              />
            ) : (
              <span className={styles.action()} />
            )
          }
        >
          {content}
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Positioner className='kmg:z-(--z-popup)' sideOffset={4}>
            <Tooltip.Popup className={styles.tooltip()}>{media.label}</Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      </Tooltip.Root>
      {selection && (
        <CheckboxInput
          checked={selection.checked}
          className={styles.checkbox()}
          id={checkboxLabelId}
          Label={
            <span className='kmg:sr-only' id={`${checkboxLabelId}-label`}>
              {selection.disabled ? `${media.label} is locked` : `Select ${media.label}`}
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
