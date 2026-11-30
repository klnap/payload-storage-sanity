import type { PayloadDocumentId } from '@/core/contracts'
import type {
  SanityMediaDocument,
  SanityMediaDocumentSyncFields,
  SanityPersistedAssetGroup,
} from '@/assets/document'

export type SanityAssetIdCarrier = {
  sanity?: SanityPersistedAssetGroup | null
}

export type PayloadMediaPatch = {
  sanity?: SanityPersistedAssetGroup | null
  filename?: string
  mimeType?: string
  width?: number | null
  height?: number | null
  sync?: SanityMediaDocumentSyncFields
  poster?: SanityMediaDocument['poster']
}

export type PayloadMediaDraft = Partial<PayloadMediaPatch> &
  SanityAssetIdCarrier & {
    id?: PayloadDocumentId | null
  }
