export type VideoCropRect = { left: number; top: number; width: number; height: number }
export const MAX_VIDEO_PROCESS_PIXELS = 9_000_000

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
    throw new Error('Video crop dimensions must be finite positive pixel values.')
  }
  if (sourceWidth * sourceHeight > MAX_VIDEO_PROCESS_PIXELS) {
    throw new Error('Video cropping supports source frames up to approximately 4K resolution.')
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
    throw new Error('The selected video crop must be a non-empty rectangle inside the video frame.')
  }
  if (width * height > MAX_VIDEO_PROCESS_PIXELS) {
    throw new Error('The selected video crop exceeds the browser processing pixel limit.')
  }
  return { left: alignedLeft, top: alignedTop, width, height }
}
