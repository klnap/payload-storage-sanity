import type { PayloadRequest } from 'payload'
import type { SanityMediaDocument } from '@/assets/document'
import { matchesPosterTarget } from '@/assets/poster'
import { isDraftUpdate } from '@/payload/document/draftStatus'
import { SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY } from '@/payload/fields'
import { withTrustedUpstreamWrite } from '@/payload/internalRequestMarkers'
import type { SanityImageAsset } from '@/sanity/assets'

export async function readVideoDocument(
  req: PayloadRequest,
  collectionSlug: string,
  id: number | string
): Promise<SanityMediaDocument | null> {
  try {
    return (await req.payload.findByID({
      collection: collectionSlug as never,
      depth: 0,
      id,
      overrideAccess: true,
      req,
    })) as SanityMediaDocument
  } catch {
    return null
  }
}

export async function persistPoster({
  asset,
  collectionSlug,
  documentId,
  req,
  sourceAssetId,
  timestamp,
  onCreate = false,
}: {
  asset: SanityImageAsset
  collectionSlug: string
  documentId: string | number
  req: PayloadRequest
  sourceAssetId: string
  timestamp: number
  onCreate?: boolean
}): Promise<{ updatedAt?: string; previousUpdatedAt?: string }> {
  const document = await readVideoDocument(req, collectionSlug, documentId)
  if (!document || !matchesPosterTarget(document, sourceAssetId, timestamp)) {
    throw new Error('Video changed or poster timestamp is outside its duration.')
  }
  const priorContext = req.context
  const previousPosterSourceAssetId = priorContext?.[SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY]
  const previousSkipCloudStorage = priorContext?.skipCloudStorage
  req.context = {
    ...priorContext,
    [SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY]: sourceAssetId,
    skipCloudStorage: true,
  }
  try {
    const saved = await withTrustedUpstreamWrite(req, () =>
      req.payload.update({
        collection: collectionSlug as never,
        data: {
          poster: { sanity: { asset }, timestamp },
        },
        depth: 0,
        draft: isDraftUpdate(
          (document as SanityMediaDocument & { _status?: unknown })._status,
          req
        ),
        id: documentId,
        overrideAccess: onCreate,
        req,
      })
    )
    const savedUpdatedAt = saved?.updatedAt
    const previousUpdatedAt = (document as SanityMediaDocument & { updatedAt?: unknown }).updatedAt
    return {
      ...(typeof savedUpdatedAt === 'string' ? { updatedAt: savedUpdatedAt } : {}),
      ...(typeof previousUpdatedAt === 'string' ? { previousUpdatedAt } : {}),
    }
  } finally {
    if (!req.context) req.context = {}
    if (previousPosterSourceAssetId === undefined) {
      delete req.context[SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY]
    } else {
      req.context[SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY] = previousPosterSourceAssetId
    }
    if (previousSkipCloudStorage === undefined) {
      delete req.context.skipCloudStorage
    } else {
      req.context.skipCloudStorage = previousSkipCloudStorage
    }
  }
}
