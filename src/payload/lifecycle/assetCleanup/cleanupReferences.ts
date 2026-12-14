import type { SanityClient } from '@sanity/client'
import type { Payload, PayloadRequest } from 'payload'
import { NATIVE_AUDIENCE } from '@/payload/upload-transport/nativeEvidence'
import { SANITY_UPLOAD_SESSION_COLLECTION } from '@/payload/upload-transport/sessionCollection'
import type { CleanupRecord } from './cleanupRecords'

function assetReferenceWhere(assetId: string, version = false) {
  const root = version ? 'version.' : ''
  return {
    or: [
      { [`${root}sanity.asset._id`]: { equals: assetId } },
      { [`${root}poster.sanity.asset._id`]: { equals: assetId } },
    ],
  }
}

/** True when a current or historical media row in any of the given collections points at the asset. */
export async function hasPayloadAssetReference(
  payload: Payload,
  collectionSlugs: readonly string[],
  assetId: string,
  req: PayloadRequest
): Promise<boolean> {
  for (const slug of collectionSlugs) {
    for (const draft of [false, true]) {
      const found = await payload.find({
        collection: slug as never,
        depth: 0,
        draft,
        limit: 1,
        locale: 'all',
        overrideAccess: true,
        pagination: false,
        req,
        where: assetReferenceWhere(assetId),
      })
      if (found.docs.length > 0) return true
    }

    const config = payload.config.collections.find((entry) => entry.slug === slug)
    if (!config?.versions) continue
    const found = await payload.findVersions({
      collection: slug as never,
      depth: 0,
      limit: 1,
      locale: 'all',
      overrideAccess: true,
      pagination: false,
      req,
      where: assetReferenceWhere(assetId, true) as never,
    })
    if (found.docs.length > 0) return true
  }
  return false
}

/** True when an upload session for the same Sanity project and dataset still holds the asset. */
export async function hasActiveUploadSession(
  payload: Payload,
  req: PayloadRequest,
  current: CleanupRecord
): Promise<boolean> {
  if (!payload.collections?.[SANITY_UPLOAD_SESSION_COLLECTION]) return false
  const found = await payload.find({
    collection: SANITY_UPLOAD_SESSION_COLLECTION as never,
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
    where: {
      and: [
        { audience: { equals: NATIVE_AUDIENCE } },
        { kind: { in: ['processing', 'claim'] } },
        { expiresAt: { greater_than: Date.now() } },
        { projectId: { equals: current.projectId } },
        { dataset: { equals: current.dataset } },
        {
          or: [
            { assetId: { equals: current.assetId } },
            { processingSourceAssetId: { equals: current.assetId } },
            { processingPosterAssetId: { equals: current.assetId } },
          ],
        },
      ],
    },
  })
  return found.docs.length > 0
}

/** True when Sanity has any document that references the asset. Uses the raw perspective, never the CDN. */
export async function hasSanityReference(
  client: SanityClient,
  assetId: string,
  signal: AbortSignal
): Promise<boolean> {
  const rawClient = client.withConfig({ perspective: 'raw', useCdn: false })
  const count = await rawClient.fetch<number>(
    'count(*[references($assetId)])',
    { assetId },
    { signal }
  )
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error('Sanity returned an invalid reference count.')
  }
  return count > 0
}
