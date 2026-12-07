import type { SanityAsset } from '@/sanity/assets'
import type { SanitySyncStatus } from '../../../assets/sync/status'

export type FetchSanityAssetResult =
  | { status: 'available'; asset: SanityAsset }
  | { status: Exclude<SanitySyncStatus, 'available'>; asset?: undefined; message?: string }
