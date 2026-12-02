import type { PayloadRequest } from 'payload'

import { isPayloadDocumentId, type PayloadDocumentId } from '@/core/contracts'
import { findReadableAssetMatch } from '@/payload/storage/findAssetBySanityAssetId'

export type MediaRowWithHash = {
  id: PayloadDocumentId
}

/**
 * Find an existing media row for identical bytes.
 * Prefer `sanity.asset.sha1hash`; fall back to `filename` containing the hash
 * (Sanity ids look like `image-{sha1}-{WxH}-{ext}`).
 */
export async function findMediaByContentHash(
  req: PayloadRequest,
  collectionSlug: string,
  contentHash: string
): Promise<MediaRowWithHash | null> {
  const byHash = await findReadableAssetMatch(req, collectionSlug, {
    'sanity.asset.sha1hash': { equals: contentHash },
  })
  if (byHash?.id != null) return { id: byHash.id }

  // JSON path queries can miss on some DB adapters; Sanity asset ids embed the sha1.
  const byFilename = await req.payload.find({
    collection: collectionSlug,
    depth: 0,
    limit: 1,
    overrideAccess: false,
    pagination: false,
    req,
    where: {
      filename: {
        contains: contentHash,
      },
    },
  })

  const filenameDoc = byFilename.docs[0]
  if (filenameDoc != null && isPayloadDocumentId(filenameDoc.id)) {
    return { id: filenameDoc.id }
  }

  return null
}
