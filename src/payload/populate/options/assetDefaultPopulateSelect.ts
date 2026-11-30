import type { CollectionConfig } from 'payload'

const assetPopulateSelect = {
  id: true,
  filename: true,
  title: true,
  caption: true,
  credit: true,
  filesize: true,
  url: true,
  thumbnailURL: true,
  width: true,
  height: true,
  focalX: true,
  focalY: true,
  alt: true,
  mimeType: true,
  sync: true,
  poster: { sanity: { asset: true } },
  sanity: { asset: true },
} as const satisfies NonNullable<CollectionConfig['defaultPopulate']>

/** Payload selects the JSON snapshot as one field. The projection controls what leaves the server. */
export function sanityMediaDefaultPopulateSelect(): NonNullable<
  CollectionConfig['defaultPopulate']
> {
  return assetPopulateSelect
}
