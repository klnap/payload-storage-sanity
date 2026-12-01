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
  signal,
}: {
  processed: { file: File; width: number; height: number; duration: number; crop?: VideoCropRect }
  sourceWidth: number
  sourceHeight: number
  frame: { timestamp: number }
  point: { x: number; y: number }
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
  const poster = await captureVideoFrameAt(file, timestamp, signal)
  const { draft, poster: preparedPoster } = await createPosterDraft(poster, timestamp, file, signal)
  signal.throwIfAborted()

  return {
    file,
    previewPoster: preparedPoster,
    point: crop ? remapFocalPointToCrop(point, pixelCrop, sourceWidth, sourceHeight) : point,
    poster: draft,
    measurement: {
      width,
      height,
      fileSize: file.size,
      sourceHash: 'sourceHash' in draft ? draft.sourceHash : undefined,
    },
  }
}
