import type { CollectionConfig } from 'payload'

/** Keep the fields needed to resolve CDN URLs when hosts request a partial document. */
export const sanityMediaForceSelect = {
  sanity: { asset: true },
  sync: true,
  url: true,
  thumbnailURL: true,
} as const satisfies NonNullable<CollectionConfig['forceSelect']>
