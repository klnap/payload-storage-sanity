import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { remapFocalPointToCrop } from '../physicalImageCrop'
import type { PendingVideoEdit } from '../save/preparationContract'
import { normalizeVideoCrop } from '../videoCropGeometry'
import { type EditorChanges, posterTimestampChanged } from './editorChanges'
import type { ConfirmedPosterFrame, VideoEditorEdits } from './VideoPosterSelector'

type Point = { x: number; y: number }

export type VideoEditContext = {
  frame: ConfirmedPosterFrame | undefined
  point: Point
  edits: VideoEditorEdits
  changes: EditorChanges
  /** The preview source changed while the editor was open. */
  sourceChanged: boolean
  savePosterWithDocument: boolean
  storedPosterTimestamp: number
  hasStoredPoster: boolean
  /** The pending edit currently recorded for this source, if any. */
  current: PendingVideoEdit | undefined
  /** The selected file or stored asset the edit applies to. */
  source: File | string | null | undefined
  updatedAt: unknown
}

/** Decides what Apply Changes records for a video. A `MediaError` means nothing may be recorded. */
export function planVideoEdit(context: VideoEditContext): {
  pending: PendingVideoEdit | undefined
  focal: Point
} {
  const { frame, point, edits, changes, current, source } = context
  if (context.sourceChanged) throw new MediaError(K.uploadPosterSourceChanged)
  if (frame && !context.savePosterWithDocument) throw new MediaError(K.uploadPosterUnavailable)
  const nextFrame = frame
    ? posterTimestampChanged(
        frame.timestamp,
        context.storedPosterTimestamp,
        context.hasStoredPoster
      )
      ? frame
      : undefined
    : current?.frame
  const rect =
    changes.crop && edits.rect
      ? normalizeVideoCrop(edits.rect, edits.sourceWidth, edits.sourceHeight)
      : changes.crop
        ? undefined
        : current?.rect
  if ((rect || nextFrame) && !source) throw new MediaError(K.uploadPosterSourceUnavailable)
  const pending =
    source && (rect || nextFrame || changes.focal || current?.focalEdited)
      ? {
          ...edits,
          rect,
          frame: nextFrame,
          point,
          source,
          updatedAt: context.updatedAt,
          focalEdited: changes.focal || current?.focalEdited,
          revision: (current?.revision ?? 0) + (changes.crop || frame ? 1 : 0),
        }
      : undefined
  const focal = rect
    ? remapFocalPointToCrop(
        point,
        { unit: 'px', x: rect.left, y: rect.top, width: rect.width, height: rect.height },
        edits.sourceWidth,
        edits.sourceHeight
      )
    : point
  return { pending, focal }
}
