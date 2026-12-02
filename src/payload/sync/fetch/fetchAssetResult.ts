import type { SanitySyncStatus } from '../../../assets/sync/status'
import type { SanityAsset } from '@/sanity/assets'

export type FetchSanityAssetResult =
  | { status: 'available'; asset: SanityAsset }
  | { status: Exclude<SanitySyncStatus, 'available'>; asset?: undefined; message?: string }
