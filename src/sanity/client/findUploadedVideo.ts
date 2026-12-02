import type { SanityClient } from '@sanity/client'
import type { JsonValue } from '@/core/contracts'
import { parseSanityAsset } from './parseSanityImageAsset'

/** Reuse the canonical asset for the same upload after a Payload rollback. */
export async function findUploadedVideo(
  client: SanityClient,
  upload: { hash: string; size: number; mimeType: string; filename: string }
): Promise<JsonValue | null> {
  const raw = await client.fetch<JsonValue | null>(
    `*[_type == "sanity.fileAsset" && sha1hash == $hash && size == $size &&
       mimeType == $mimeType && originalFilename == $filename] | order(_id asc)[0]`,
    upload
  )
  const asset = raw == null ? null : parseSanityAsset(raw)
  return asset?._type === 'sanity.fileAsset' &&
    asset._id.startsWith(`file-${upload.hash}-`) &&
    asset.sha1hash === upload.hash &&
    asset.size === upload.size &&
    asset.mimeType === upload.mimeType &&
    asset.originalFilename === upload.filename
    ? raw
    : null
}
