export const NATIVE_IMAGE_BYTES = 32 * 1024 * 1024
export const NATIVE_VIDEO_BYTES = 100 * 1024 * 1024

export function nativeMediaLimit(mimeType: string) {
  switch (mimeType) {
    case 'image/jpeg':
    case 'image/png':
    case 'image/webp':
      return NATIVE_IMAGE_BYTES
    case 'video/mp4':
    case 'video/quicktime':
    case 'video/webm':
    case 'video/x-matroska':
      return NATIVE_VIDEO_BYTES
    default:
      return 0
  }
}
