import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
export type VideoCropRect = { left: number; top: number; width: number; height: number }
const MAX_VIDEO_PROCESS_PIXELS = 9_000_000

export function resolveVideoEditorCrop(
  crop: { unit?: string; x: number; y: number; width: number; height: number },
  sourceWidth: number,
  sourceHeight: number
): VideoCropRect | undefined {
  const scaleX = crop.unit === 'px' ? 1 : sourceWidth / 100
  const scaleY = crop.unit === 'px' ? 1 : sourceHeight / 100
  const left = Math.round(crop.x * scaleX)
  const top = Math.round(crop.y * scaleY)
  const width = Math.min(Math.round(crop.width * scaleX), sourceWidth - left)
  const height = Math.min(Math.round(crop.height * scaleY), sourceHeight - top)
  if (left === 0 && top === 0 && width === sourceWidth && height === sourceHeight) return undefined
  return { left, top, width, height }
}

export function posterPreviewLayout(
  crop: VideoCropRect | undefined,
  video: Pick<VideoCropRect, 'width' | 'height'>
) {
  const { left, top, width, height } = crop ?? { left: 0, top: 0, ...video }
  return {
    ratio: width / height,
    width: (video.width / width) * 100,
    height: (video.height / height) * 100,
    left: (-left / width) * 100,
    top: (-top / height) * 100,
  }
}

export function videoCropInsets(rect: VideoCropRect, width: number, height: number) {
  return [
    (rect.top / height) * 100,
    ((width - rect.left - rect.width) / width) * 100,
    ((height - rect.top - rect.height) / height) * 100,
    (rect.left / width) * 100,
  ]
}

export function normalizeVideoCrop(
  crop: VideoCropRect,
  sourceWidth: number,
  sourceHeight: number
): VideoCropRect {
  if (
    ![crop.left, crop.top, crop.width, crop.height, sourceWidth, sourceHeight].every(
      Number.isFinite
    ) ||
    !Number.isInteger(sourceWidth) ||
    !Number.isInteger(sourceHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0
  ) {
    throw new MediaError(K.videoCropInvalidDimensions)
  }
  if (sourceWidth * sourceHeight > MAX_VIDEO_PROCESS_PIXELS) {
    throw new MediaError(K.videoCropSourcePixelLimit)
  }
  const left = Math.floor(crop.left)
  const top = Math.floor(crop.top)
  const right = Math.ceil(crop.left + crop.width)
  const bottom = Math.ceil(crop.top + crop.height)
  // H.264 4:2:0 encoders generally require even dimensions and aligned origins.
  const alignedLeft = Math.max(0, left - (left % 2))
  const alignedTop = Math.max(0, top - (top % 2))
  const alignedRight = right - (right % 2)
  const alignedBottom = bottom - (bottom % 2)
  const width = alignedRight - alignedLeft
  const height = alignedBottom - alignedTop
  if (
    crop.width <= 0 ||
    crop.height <= 0 ||
    alignedLeft >= sourceWidth ||
    alignedTop >= sourceHeight ||
    alignedRight > sourceWidth ||
    alignedBottom > sourceHeight ||
    width < 2 ||
    height < 2
  ) {
    throw new MediaError(K.videoCropBounds)
  }
  if (width * height > MAX_VIDEO_PROCESS_PIXELS) {
    throw new MediaError(K.videoCropOutputPixelLimit)
  }
  return { left: alignedLeft, top: alignedTop, width, height }
}
