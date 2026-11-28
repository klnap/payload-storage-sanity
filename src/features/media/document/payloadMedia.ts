import type { PayloadDocumentId } from '@/core/contracts'
import type {
  SanityMediaDocumentSyncFields,
  SanityPersistedAssetGroup,
} from '@/features/media/document'
import type { SanityMediaDocument } from './sanityStorageDocument'

export type SanityAssetIdCarrier = {
  sanity?: SanityPersistedAssetGroup | null
}

export type PayloadMediaPatch = {
  sanity?: SanityPersistedAssetGroup | null
  filename?: string
  sync?: SanityMediaDocumentSyncFields
  mediaMetadata?: SanityMediaDocument['mediaMetadata']
}

export type PayloadMediaDraft = Partial<PayloadMediaPatch> &
  SanityAssetIdCarrier & {
    id?: PayloadDocumentId | null
  }
