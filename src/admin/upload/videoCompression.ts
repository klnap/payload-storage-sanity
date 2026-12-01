export const VIDEO_COMPRESSION_MAX_EDGE = 1920
export const VIDEO_COMPRESSION_MAX_BYTES = 25 * 1024 * 1024

export function videoCompressionDimensions(width: number, height: number) {
  const scale = Math.min(1, VIDEO_COMPRESSION_MAX_EDGE / Math.max(width, height))
  return {
    width: Math.max(2, 2 * Math.floor((width * scale) / 2)),
    height: Math.max(2, 2 * Math.floor((height * scale) / 2)),
  }
}

export function videoCompressionBitrate(
  { width, height }: { width: number; height: number },
  bytes: number,
  duration: number,
  audioBitrate: number
): number {
  const usableBits = bytes * 8 * 0.9
  return Math.floor(Math.min(width * height * 2, usableBits / duration - audioBitrate))
}
