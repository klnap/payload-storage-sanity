import type { JsonObject } from '@/core/contracts'
import type { PayloadMediaDraft, PayloadMediaPatch } from '@/payload/document/payloadAsset'
import type { SanityAsset } from '@/sanity/assets'
import { toPersistedSanityAssetDocument } from '@/sanity/assets'

export type UploadFileMeta = {
  filename: string
  mimeType: string
}

export function mapSanityUploadToMedia(
  asset: SanityAsset,
  file: UploadFileMeta,
  data: PayloadMediaDraft = {},
  raw: JsonObject | undefined
): PayloadMediaPatch {
  const assetDocument = toPersistedSanityAssetDocument(raw ?? {}, asset)
  const dimensions = asset.metadata?.dimensions

  return {
    ...data,
    ...(dimensions && { width: dimensions.width, height: dimensions.height }),
    mimeType: file.mimeType,
    sanity: {
      asset: assetDocument,
    },
  } satisfies PayloadMediaPatch
}
