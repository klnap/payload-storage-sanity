'use client'

import type { CSSProperties, KeyboardEvent, PointerEvent, RefObject } from 'react'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { useMediaTranslation } from '../../useMediaTranslation'
import type { posterPreviewLayout } from '../videoCropGeometry'
import { formatPosterTime } from './posterTime'

type PosterLayout = ReturnType<typeof posterPreviewLayout>

type PosterFrameSidebarProps = {
  previewRef: RefObject<HTMLCanvasElement | null>
  layout: PosterLayout | undefined
  showingVideoFrame: boolean
  poster: string | undefined
  onPosterLoad: () => void
  onPosterError: () => void
  canSelectFrame: boolean
  lastTimestamp: number
  length: number
  currentTime: number
  progress: number
  entryText: string | undefined
  onScrub: (time: number) => void
  onScrubStart: (event: PointerEvent<HTMLInputElement>) => void
  onEntryChange: (text: string) => void
  onEntryCommit: () => void
  onEntryCancel: () => void
}

function layoutStyle(layout: PosterLayout | undefined) {
  return (
    layout &&
    ({
      '--pss-poster-ratio': layout.ratio,
      '--pss-poster-width': `${layout.width}%`,
      '--pss-poster-height': `${layout.height}%`,
      '--pss-poster-left': `${layout.left}%`,
      '--pss-poster-top': `${layout.top}%`,
    } as CSSProperties)
  )
}

/** Poster frame preview, timeline slider and typed time entry shown in the editor sidebar. */
export function PosterFrameSidebar({
  previewRef,
  layout,
  showingVideoFrame,
  poster,
  onPosterLoad,
  onPosterError,
  canSelectFrame,
  lastTimestamp,
  length,
  currentTime,
  progress,
  entryText,
  onScrub,
  onScrubStart,
  onEntryChange,
  onEntryCommit,
  onEntryCancel,
}: PosterFrameSidebarProps) {
  const mt = useMediaTranslation()
  const onEntryKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      onEntryCommit()
    } else if (event.key === 'Escape' && entryText !== undefined) {
      event.stopPropagation()
      onEntryCancel()
    }
  }
  return (
    <section className='edit-upload__groupWrap pss-video-poster-group'>
      <div className='edit-upload__titleWrap'>
        <h3>{mt(K.uploadPosterFrame)}</h3>
      </div>
      <div className='pss-video-poster-frame'>
        <div className='pss-video-poster-viewport'>
          <div className='pss-video-poster-crop' style={layoutStyle(layout)}>
            <canvas
              className='pss-video-poster-preview'
              hidden={!showingVideoFrame}
              ref={previewRef}
              role='img'
              aria-label={mt(K.uploadPosterSelectedFrame)}
            />
            {!showingVideoFrame && poster && (
              <img
                alt={mt(K.uploadPosterSelectedFrame)}
                className='pss-video-poster-preview'
                onLoad={onPosterLoad}
                onError={onPosterError}
                src={poster}
              />
            )}
          </div>
        </div>
      </div>
      <div className='pss-video-poster-timeline'>
        <input
          aria-label={mt(K.uploadPosterTimeline)}
          className='pss-video-poster-timeline__input'
          disabled={!canSelectFrame}
          max={lastTimestamp}
          min={0}
          onChange={(event) => onScrub(Number(event.target.value))}
          onPointerDown={onScrubStart}
          step={0.01}
          style={{ '--pss-progress': `${progress}%` } as CSSProperties}
          type='range'
          value={currentTime}
        />
        <div className='pss-video-poster-timeline__row'>
          <output className='pss-video-poster-timeline__time'>
            {formatPosterTime(currentTime)} / {formatPosterTime(length)}
          </output>
          <div className='edit-upload__input pss-video-poster-timeline__field'>
            <input
              aria-label={mt(K.uploadPosterTimeEntry)}
              autoComplete='off'
              className='pss-video-poster-timeline__entry'
              disabled={!canSelectFrame}
              inputMode='decimal'
              onBlur={onEntryCommit}
              onChange={(event) => onEntryChange(event.target.value)}
              onKeyDown={onEntryKeyDown}
              type='text'
              value={entryText ?? formatPosterTime(currentTime)}
            />
          </div>
        </div>
      </div>
    </section>
  )
}
