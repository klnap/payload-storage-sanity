import type { UploadEdits } from 'payload'
import { isImageCrop } from '../physicalImageCrop'
import { normalizeVideoCrop, resolveVideoEditorCrop } from '../videoCropGeometry'

export type FrameDimensions = { width: number; height: number }

export type PosterFrame = { timestamp: number; canvas: HTMLCanvasElement }

export function getVideoCrop(
  crop: UploadEdits['crop'],
  { width: sourceWidth, height: sourceHeight }: FrameDimensions
) {
  if (!isImageCrop(crop)) return undefined
  const rect = resolveVideoEditorCrop(crop, sourceWidth, sourceHeight)
  return rect ? { rect, sourceWidth, sourceHeight } : undefined
}

export function resolveCropOutput(crop: UploadEdits['crop'], source: FrameDimensions) {
  const rect = getVideoCrop(crop, source)?.rect
  if (!rect) return
  try {
    return normalizeVideoCrop(rect, source.width, source.height)
  } catch {
    return rect
  }
}

/** Payload's EditUpload needs an image with the source dimensions for its pixel inputs. */
export function sizingImageSvg({ width, height }: FrameDimensions) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`
}

export function posterTimeline({
  length,
  initialTimestamp,
  selection,
}: {
  length: number
  initialTimestamp: number
  selection: number | undefined
}) {
  const lastTimestamp = Math.max(0, length - 0.05)
  const initialPosition =
    lastTimestamp > 0 ? Math.min(initialTimestamp, lastTimestamp) : initialTimestamp
  return { lastTimestamp, initialPosition, position: selection ?? initialPosition }
}

/** Until the duration is known lastTimestamp is 0; clamping then would show 0:00 and jump later. */
export function timelineReadout({
  playhead,
  position,
  lastTimestamp,
}: {
  playhead: number | undefined
  position: number
  lastTimestamp: number
}) {
  const current = playhead ?? position
  const currentTime = lastTimestamp > 0 ? Math.min(current, lastTimestamp) : current
  const progress = lastTimestamp > 0 ? (currentTime / lastTimestamp) * 100 : 0
  return { currentTime, progress }
}

/** The canvas shows the frame at the selected time, or the last frame while a changed poster waits. */
export function selectPreviews({
  frame,
  pendingFrame,
  position,
  posterChanged,
}: {
  frame: PosterFrame | undefined
  pendingFrame: { timestamp: number; preview?: HTMLCanvasElement } | undefined
  position: number
  posterChanged: boolean
}) {
  const selectedPreview =
    frame?.timestamp === position
      ? frame.canvas
      : pendingFrame?.timestamp === position
        ? pendingFrame.preview
        : undefined
  const visiblePreview =
    selectedPreview ?? (posterChanged ? (frame?.canvas ?? pendingFrame?.preview) : undefined)
  return { selectedPreview, visiblePreview }
}
