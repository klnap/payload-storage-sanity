import type { FocalPoint } from 'payload'
import type { VideoCropRect } from '../videoCropGeometry'

type CropBounds = { x: number; y: number; width: number; height: number }

export type EditorChanges = { crop: boolean; focal: boolean; poster: boolean }

export function editorChanges({
  crop,
  initialCrop,
  focal,
  initialFocal,
  poster,
}: {
  crop?: CropBounds
  initialCrop?: CropBounds
  focal?: FocalPoint
  initialFocal: FocalPoint
  poster: boolean
}): EditorChanges {
  return {
    crop: Boolean(
      crop &&
        initialCrop &&
        (['x', 'y', 'width', 'height'] as const).some((axis) => crop[axis] !== initialCrop[axis])
    ),
    focal: Boolean(focal && (focal.x !== initialFocal.x || focal.y !== initialFocal.y)),
    poster,
  }
}

export function videoEditorOperation(changes: EditorChanges, rect?: VideoCropRect) {
  if (changes.crop && rect) return 'crop'
  if (changes.poster) return 'poster'
  if (changes.crop || changes.focal) return 'metadata'
  return 'none'
}

export function posterTimestampChanged(
  selection: number | undefined,
  initial: number,
  hasPoster: boolean
) {
  return selection !== undefined && (!hasPoster || Math.abs(selection - initial) >= 0.005)
}

// Each edit invalidates the previous result immediately. Waiting briefly before seeking
// keeps fast drags from sending a burst of seeks to the playback element.
export function createPosterPreviewQueue(
  schedule: (start: () => void) => () => void = (start) => {
    const timer = setTimeout(start, 60)
    return () => clearTimeout(timer)
  }
) {
  let generation = 0
  let cancelScheduled: (() => void) | undefined
  const invalidate = () => {
    generation++
    cancelScheduled?.()
    cancelScheduled = undefined
  }
  const isCurrent = (request: number) => request === generation
  return {
    invalidate,
    isCurrent,
    enqueue(start: (request: number) => void) {
      invalidate()
      const request = generation
      cancelScheduled = schedule(() => {
        if (!isCurrent(request)) return
        cancelScheduled = undefined
        start(request)
      })
    },
  }
}
