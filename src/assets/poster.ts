import { mediaTypeFromMimeType } from '@/core/asset-kind'
import { getSanityAssetFromMedia, getSanityAssetId, getSanityAssetMetadata } from '@/sanity/assets'
import type { SanityMediaDocument } from './document'

export function posterUploadFilename(document: SanityMediaDocument, mimeType: string): string {
  const originalFilename = getSanityAssetFromMedia(document)?.originalFilename
  const name =
    (typeof originalFilename === 'string' && originalFilename.trim()) || document.filename
  const basename = name?.split(/[/\\]/).at(-1)?.trim()
  const stem = basename
    ?.replace(/\.[^.]+$/, '')
    .replace(/[:\p{Cc}]/gu, '-')
    .trim()
  const subtype = mimeType.toLowerCase().split(';', 1)[0]?.split('/')[1]
  const extension =
    subtype === 'jpeg' ? 'jpg' : subtype === 'png' || subtype === 'webp' ? subtype : 'img'
  return `${Array.from(stem || 'video')
    .slice(0, 120)
    .join('')}_poster.${extension}`
}

export function isOutsideVideoDuration(document: SanityMediaDocument, timestamp: number): boolean {
  const duration = getSanityAssetMetadata(document)?.duration
  return (
    typeof duration === 'number' &&
    Number.isFinite(duration) &&
    duration >= 0 &&
    timestamp > duration
  )
}

export function hasPosterSignature(mimeType: string, bytes: Uint8Array): boolean {
  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  }
  if (mimeType === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    )
  }
  if (mimeType === 'image/webp') {
    return (
      bytes.length >= 12 &&
      String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP'
    )
  }
  return false
}

export function matchesPosterTarget(
  document: SanityMediaDocument,
  sourceAssetId: string | undefined,
  timestamp: number
): boolean {
  return (
    mediaTypeFromMimeType(document.mimeType) === 'video' &&
    (sourceAssetId === undefined || getSanityAssetId(document) === sourceAssetId) &&
    !isOutsideVideoDuration(document, timestamp)
  )
}
