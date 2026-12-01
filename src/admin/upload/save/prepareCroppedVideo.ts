import { createPhysicallyCroppedImage, remapFocalPointToCrop } from '../physicalImageCrop'
import { cropVideoFile, type VideoCropProgress, type VideoCropRect } from '../videoCrop'
import { createPosterDraft } from './preparePosterDraft'

export async function prepareCroppedVideo({
  source,
  filename,
  rect,
  compress,
  sourceWidth,
  sourceHeight,
  frame,
  point,
  signal,
  onProgress,
}: {
  source: File | { url: string }
  filename?: string
  rect: VideoCropRect
  compress?: boolean
  sourceWidth: number
  sourceHeight: number
  frame: { blob: Blob; timestamp: number }
  point: { x: number; y: number }
  signal: AbortSignal
  onProgress: (progress: VideoCropProgress) => void
}) {
  const processed = await cropVideoFile({
    source,
    filename,
    crop: rect,
    compress,
    signal,
    onProgress,
  })
  const pixelCrop = {
    unit: 'px' as const,
    x: processed.crop.left,
    y: processed.crop.top,
    width: processed.crop.width,
    height: processed.crop.height,
  }
  const poster = await createPhysicallyCroppedImage(
    frame.blob,
    processed.file.name,
    pixelCrop,
    signal
  )
  const { draft } = await createPosterDraft(poster.file, frame.timestamp, processed.file)
  signal.throwIfAborted()

  return {
    file: processed.file,
    point: remapFocalPointToCrop(point, pixelCrop, sourceWidth, sourceHeight),
    poster: draft,
    measurement: {
      width: processed.width,
      height: processed.height,
      fileSize: processed.file.size,
      sourceHash: 'sourceHash' in draft ? draft.sourceHash : undefined,
    },
  }
}
