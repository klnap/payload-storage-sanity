import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { normalizeVideoCrop, type VideoCropRect } from '../videoCropGeometry'
import type { PendingVideoEdit } from './preparationContract'

export type VideoEditPlan = {
  playbackSource: string
  rect: VideoCropRect | undefined
  /** Set when the poster is saved with the document. */
  posterTimestamp: number | undefined
  removeAudio: boolean
  /** The video bytes must change. Otherwise only the poster frame is needed. */
  transform: boolean
}

/**
 * What a pending video edit asks for, independent of the engine. Browser and server adapters
 * read the same plan, so they cannot disagree about crop, poster or audio removal.
 */
export function planVideoEdit(input: {
  edit: Pick<PendingVideoEdit, 'rect' | 'sourceWidth' | 'sourceHeight' | 'frame'>
  activeSource: string | undefined
  savePosterWithDocument: boolean
  hasStoredPoster: boolean
  currentPosterTimestamp: number
  /** Audio removal is configured and the video is a newly selected local file. */
  removeAudio: boolean
}): VideoEditPlan {
  const { edit, activeSource } = input
  if (!activeSource || (edit.frame && edit.frame.source !== activeSource))
    throw new MediaError(K.uploadPosterSourceChanged)
  const rect = edit.rect && normalizeVideoCrop(edit.rect, edit.sourceWidth, edit.sourceHeight)
  return {
    playbackSource: activeSource,
    rect,
    posterTimestamp:
      input.savePosterWithDocument && (edit.frame || input.hasStoredPoster)
        ? input.currentPosterTimestamp
        : undefined,
    removeAudio: input.removeAudio,
    transform: Boolean(rect || input.removeAudio),
  }
}
