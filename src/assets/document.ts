import type {
  SanityAssetMediaRow,
  SanityImageAsset,
  SanityPersistedAssetGroup,
} from '@/sanity/assets'
import type { SanityMediaSyncFields } from '@/assets/sync/assetSync'

export type { SanityPersistedAssetGroup } from '@/sanity/assets'

/** Document sync group stored alongside the asset. */
export type SanityMediaDocumentSyncFields = SanityMediaSyncFields

export type SanityMediaDocument = SanityAssetMediaRow & {
  id?: number | string | null
  name?: string | null
  title?: string | null
  alt?: string | Record<string, string | null> | null
  caption?: string | Record<string, string | null> | null
  credit?: string | Record<string, string | null> | null
  filename?: string | null
  mimeType?: string | null
  filesize?: number | null
  width?: number | null
  height?: number | null
  focalX?: number | null
  focalY?: number | null
  prefix?: string | null
  sizes?: Record<string, Record<string, unknown> | null> | null
  poster?: {
    sanity?: { asset?: SanityImageAsset | null } | null
    timestamp?: number | null
  } | null
  sync?: SanityMediaDocumentSyncFields | null
  createdAt?: string | null
  sanity?: SanityPersistedAssetGroup | null
}
