import type { Payload } from 'payload'
import type { PayloadDocumentId } from '@/core/contracts'
import type { SanitySyncStatus } from '../../assets/sync/status'
import type { WithMediaSync } from '../../assets/sync/assetSync'
import { mergeMediaSync } from '../../assets/sync/assetSync'
import type { PayloadMediaPatch } from '@/payload/document/payloadAsset'
import { findAllMediaBySanityAssetId } from '../usage/scan/findAllAssetBySanityAssetId'
import { writeSyncForAsset } from './writeSyncForAsset'

export type MarkMediaSyncArgs = {
  payload: Payload
  collectionSlug: string
  sanityAssetId: string
  syncStatus?: SanitySyncStatus
  status?: SanitySyncStatus
  errorAt?: string | null
  patch?: PayloadMediaPatch
  req?: Parameters<Payload['update']>[0]['req']
  /**
   * `true` runs the row reads and writes under the request's own Payload access. Use it for
   * operator-initiated work (reconcile). The Sanity webhook is a signed system call and keeps `false`.
   */
  enforceAccess?: boolean
  /** Atomic deletion has already taken the upstream content hash lock. */
  tryLock?: boolean
}

/** Updates every Payload media row that references a Sanity asset `_id`. */
export async function markMediaBySanityAssetId({
  payload,
  collectionSlug,
  sanityAssetId,
  syncStatus,
  status,
  errorAt,
  patch = {},
  req,
  enforceAccess = false,
  tryLock = false,
}: MarkMediaSyncArgs): Promise<PayloadDocumentId[]> {
  const effectiveStatus = status ?? syncStatus ?? 'missing'
  const overrideAccess = !enforceAccess

  const matches = await findAllMediaBySanityAssetId({
    payload,
    collectionSlug,
    sanityAssetId,
    req,
  })

  const updatedIds: PayloadDocumentId[] = []

  for (const { id } of matches) {
    const doc = await payload.findByID({
      collection: collectionSlug,
      depth: 0,
      id,
      overrideAccess,
      disableErrors: true,
      req,
    })

    if (doc == null) continue

    const data: PayloadMediaPatch = {
      ...patch,
      ...mergeMediaSync(
        // SAFETY: findByID returns a media row compatible with WithMediaSync
        doc as WithMediaSync,
        {
          status: effectiveStatus,
          checkedAt: new Date().toISOString(),
          errorAt: errorAt !== undefined ? errorAt : undefined,
        }
      ),
    }

    const updated = await writeSyncForAsset({
      payload,
      collectionSlug,
      id,
      sanityAssetId,
      data,
      overrideAccess,
      req,
      tryLock,
    })
    if (updated) updatedIds.push(id)
  }

  return updatedIds
}
