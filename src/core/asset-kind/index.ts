export type MediaType = 'image' | 'video' | 'audio' | 'file'

/** Classify an asset using its MIME type. */
export function mediaTypeFromMimeType(mimeType?: string | null): MediaType {
  const mime = mimeType?.split(';', 1)[0]?.trim().toLowerCase()
  if (mime?.startsWith('image/')) return 'image'
  if (mime?.startsWith('video/')) return 'video'
  if (mime?.startsWith('audio/')) return 'audio'
  return 'file'
}
