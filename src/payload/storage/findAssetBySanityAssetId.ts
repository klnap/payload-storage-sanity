import type { PayloadRequest, Where } from 'payload'

import { isPayloadDocumentId, type PayloadDocumentId } from '@/core/contracts'

export type MediaRowBySanityAsset = {
  /** Null when a row exists but the requester cannot read it; its id is never disclosed. */
  id: PayloadDocumentId | null
}

/** First media row pointing at a Sanity asset `_id` (excluding optional document id). */
export async function findMediaBySanityAssetId(
  req: PayloadRequest,
  collectionSlug: string,
  sanityAssetId: string,
  excludeId?: PayloadDocumentId | null
): Promise<MediaRowBySanityAsset | null> {
  const assetId = (sanityAssetId ?? '').trim()
  if (!assetId) return null
  const where: Where =
    excludeId != null
      ? {
          and: [{ 'sanity.asset._id': { equals: assetId } }, { id: { not_equals: excludeId } }],
        }
      : {
          'sanity.asset._id': { equals: assetId },
        }

  return findReadableAssetMatch(req, collectionSlug, where)
}

/** Search the private snapshot internally, then disclose only IDs the requester can read. */
export async function findReadableAssetMatch(
  req: PayloadRequest,
  collectionSlug: string,
  where: Where
): Promise<MediaRowBySanityAsset | null> {
  let page = 1
  let hasMatch = false
  while (true) {
    const matches = await req.payload.find({
      collection: collectionSlug,
      depth: 0,
      limit: 50,
      overrideAccess: true,
      page,
      pagination: true,
      req,
      select: { id: true },
      sort: 'id',
      where,
    })
    const ids = matches.docs.map((doc) => doc.id).filter(isPayloadDocumentId)
    if (ids.length > 0) {
      hasMatch = true
      // Payload rejects an access-scoped filter through a private JSON field.
      // Scope the second query to candidate IDs so collection read access still applies.
      const readable = await req.payload.find({
        collection: collectionSlug,
        depth: 0,
        limit: 1,
        overrideAccess: false,
        pagination: false,
        req,
        select: { id: true },
        where: { id: { in: ids } },
      })
      const id = readable.docs[0]?.id
      if (isPayloadDocumentId(id) && ids.includes(id)) return { id }
    }
    if (!matches.hasNextPage) return hasMatch ? { id: null } : null
    page += 1
  }
}
