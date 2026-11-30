import type { SanityClient } from '@sanity/client'
import type { JsonValue } from '@/core/contracts'
import type { SanityAsset } from '@/sanity/assets'
import { parseSanityAsset } from './parseSanityImageAsset'

/** Load the canonical image or file asset document, including available metadata. */
export async function fetchSanityAsset(
  client: SanityClient,
  assetId: string
): Promise<SanityAsset> {
  const doc = await client.fetch<JsonValue | null>(
    `*[_id == $id && _type in ["sanity.imageAsset", "sanity.fileAsset"]][0]`,
    { id: assetId }
  )

  if (doc == null) {
    throw new Error(`Sanity asset not found: ${assetId}`)
  }

  const asset = parseSanityAsset(doc)
  if (!asset) {
    throw new Error(`Invalid Sanity asset response for ${assetId}`)
  }

  return asset
}
