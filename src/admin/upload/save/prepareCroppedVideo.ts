import { remapFocalPointToCrop } from '../physicalImageCrop'
import type { VideoCropRect } from '../videoCropGeometry'
import { captureVideoFrameAt } from '../videoFrame'
import { createPosterDraft } from './preparePosterDraft'

export async function prepareCroppedVideo({
  processed,
  sourceWidth,
  sourceHeight,
  frame,
  point,
  posterPolicy = 'required',
  signal,
}: {
  processed: { file: File; width: number; height: number; duration: number; crop?: VideoCropRect }
  sourceWidth: number
  sourceHeight: number
  frame: { timestamp: number }
  point: { x: number; y: number }
  posterPolicy?: 'required' | 'optional' | 'disabled'
  signal: AbortSignal
}) {
  const { file, width, height, crop } = processed
  const pixelCrop = {
    unit: 'px' as const,
    x: crop?.left ?? 0,
    y: crop?.top ?? 0,
    width: crop?.width ?? sourceWidth,
    height: crop?.height ?? sourceHeight,
  }
  const timestamp = Math.min(frame.timestamp, Math.max(0, processed.duration - 0.05))
  let prepared: Awaited<ReturnType<typeof createPosterDraft>> | undefined
  if (posterPolicy !== 'disabled') {
    try {
      const poster = await captureVideoFrameAt(file, timestamp, signal)
      prepared = await createPosterDraft(poster, timestamp, file, signal)
    } catch (error) {
      signal.throwIfAborted()
      if (posterPolicy === 'required') throw error
    }
  }
  signal.throwIfAborted()

  return {
    file,
    previewPoster: prepared?.poster,
    point: crop ? remapFocalPointToCrop(point, pixelCrop, sourceWidth, sourceHeight) : point,
    poster: prepared?.draft,
    measurement: {
      width,
      height,
      fileSize: file.size,
      sourceHash:
        prepared && 'sourceHash' in prepared.draft ? prepared.draft.sourceHash : undefined,
    },
  }
}
