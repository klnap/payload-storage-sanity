import type { JsonObject } from '@/core/contracts'
import type { MediaType } from '@/core/config'
import type { PayloadMediaDraft, PayloadMediaPatch } from '@/features/media/document'
import type { SanityAsset } from '@/sanity/assets'
import { toPersistedSanityAssetDocument } from '@/sanity/assets'

export type UploadFileMeta = {
  filename: string
  mimeType: string
}

export function mapSanityUploadToMedia(
  asset: SanityAsset,
  _file: UploadFileMeta,
  data: PayloadMediaDraft = {},
  raw: JsonObject | undefined,
  mediaType: MediaType
): PayloadMediaPatch {
  const assetDocument = toPersistedSanityAssetDocument(raw ?? {}, asset)
  const dimensions = asset.metadata?.dimensions
  const duration = asset._type === 'sanity.fileAsset' ? asset.metadata?.duration : undefined

  return {
    ...data,
    mediaMetadata: {
      mediaType,
      ...(dimensions ? { width: dimensions.width, height: dimensions.height } : undefined),
      ...(duration != null ? { duration } : undefined),
    },
    sanity: {
      asset: assetDocument,
    },
  } satisfies PayloadMediaPatch
}
