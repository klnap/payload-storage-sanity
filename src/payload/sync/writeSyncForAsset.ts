import {
  createLocalReq,
  executeAccess,
  type Payload,
  type PayloadRequest,
  type Where,
} from 'payload'
import type { PayloadDocumentId } from '@/core/contracts'
import type { PayloadMediaPatch } from '@/payload/document/payloadAsset'
import { withTrustedUpstreamWrite } from '@/payload/internalRequestMarkers'

const syncTargets = new WeakMap<
  object,
  { assetId: string; posterAssetId?: string; tryLock: boolean }
>()

export class StaleMediaSyncError extends Error {
  constructor() {
    super('The media source changed before synchronization.')
  }
}

export function readSyncTarget(req: PayloadRequest) {
  return syncTargets.get(req) ?? (req.context && syncTargets.get(req.context))
}

/** Bind a Payload write to the asset checked upstream, without accepting a client context flag. */
export async function writeSyncForAsset({
  payload,
  collectionSlug,
  id,
  sanityAssetId,
  posterAssetId,
  data,
  req,
  overrideAccess,
  tryLock = false,
}: {
  payload: Payload
  collectionSlug: string
  id: PayloadDocumentId
  sanityAssetId: string
  posterAssetId?: string
  data: PayloadMediaPatch
  req?: Parameters<Payload['update']>[0]['req']
  overrideAccess: boolean
  tryLock?: boolean
}): Promise<boolean> {
  const context = { ...req?.context }
  const writeReq = req
    ? { ...req, context }
    : payload.config
      ? await createLocalReq({ context }, payload)
      : undefined
  // Sync updates should never copy an earlier poster observation onto a replaced poster.
  const { poster, ...mainSync } = data.sync ?? {}
  if (data.sync) {
    data = { ...data, sync: { ...mainSync, ...(posterAssetId && { poster }) } }
  }

  const collection = payload.collections?.[collectionSlug]?.config
  const db = payload.db
  const statusOnly = data.sync && Object.keys(data).every((key) => key === 'sync')
  if (statusOnly && !tryLock && writeReq && collection && /postgres/.test(db?.packageName ?? '')) {
    const access = overrideAccess
      ? true
      : await executeAccess({ req: writeReq as PayloadRequest, id, data }, collection.access.update)
    // Query-based policies may require joins that the atomic adapter path cannot apply.
    if (access === true) {
      const conditions: Where[] = [
        { id: { equals: id } },
        { 'sanity.asset._id': { equals: sanityAssetId } },
      ]
      if (posterAssetId) conditions.push({ 'poster.sanity.asset._id': { equals: posterAssetId } })
      const updated = await db.updateOne({
        collection: collectionSlug,
        where: { and: conditions },
        options: { atomic: true },
        data: { sync: data.sync, updatedAt: null },
        req: writeReq,
      })
      return updated != null
    }
  }

  if (writeReq) {
    const target = { assetId: sanityAssetId, posterAssetId, tryLock }
    syncTargets.set(writeReq, target)
    if (writeReq.context) syncTargets.set(writeReq.context, target)
  }

  try {
    await withTrustedUpstreamWrite(writeReq, () =>
      payload.update({
        collection: collectionSlug,
        id,
        data,
        depth: 0,
        overrideAccess,
        req: writeReq,
      })
    )
    return true
  } catch (error) {
    if (error instanceof StaleMediaSyncError && req?.transactionID == null) return false
    throw error
  } finally {
    if (writeReq) {
      syncTargets.delete(writeReq)
      if (writeReq.context) syncTargets.delete(writeReq.context)
    }
  }
}
