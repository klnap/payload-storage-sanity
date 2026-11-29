import type { SanityClient } from '@sanity/client'
import type { Payload } from 'payload'
import { isPayloadDocumentId, type PayloadDocumentId } from '@/core/contracts'
import {
  collectWebhookAssetIds,
  createSanityAssetFetchCache,
  fetchSanityAssetSafe,
  isSanityAssetId,
  markMediaBySanityAssetId,
  mediaPatchFromSanityAsset,
  mergeMediaSync,
  type SanityWebhookPayload,
  webhookMatchesProject,
} from '@/features/asset-sync'
import type { PayloadMediaDraft } from '@/features/media/document'
import { findAllMediaBySanityAssetId } from '@/features/media/usage'
import { deleteSanityAssetRowsAtomically } from './deleteAssetAtomically'

export type HandleSanityWebhookArgs = {
  payload: Payload
  client: SanityClient
  collectionSlug: string
  body: SanityWebhookPayload
  projectId: string
  dataset: string
  onDeleted?: 'mark' | 'delete'
  req?: Parameters<Payload['update']>[0]['req']
}

export type HandleSanityWebhookResult = {
  created: number
  deleted: number
  updated: number
  ignored: number
  errors: number
}

function errorMessage(error: Error): string {
  return error.message
}

export async function handleSanityWebhookEvent({
  payload,
  client,
  collectionSlug,
  body,
  projectId,
  dataset,
  onDeleted = 'mark',
  req,
}: HandleSanityWebhookArgs): Promise<HandleSanityWebhookResult> {
  if (!webhookMatchesProject({ body, projectId, dataset })) {
    return { created: 0, deleted: 0, updated: 0, ignored: 0, errors: 0 }
  }

  const result: HandleSanityWebhookResult = {
    created: 0,
    deleted: 0,
    updated: 0,
    ignored: 0,
    errors: 0,
  }

  const { created, deleted, updated } = collectWebhookAssetIds(body)
  const createdIds = created.filter(isSanityAssetId)
  const deletedIds = deleted.filter(isSanityAssetId)
  const updatedIds = updated.filter(isSanityAssetId)
  const fetchCache = createSanityAssetFetchCache()

  for (const sanityAssetId of deletedIds) {
    try {
      if (onDeleted === 'delete') {
        // A deleted event is not proof: delete rows only when upstream confirms the asset is gone.
        // The check is repeated under the asset lock inside deleteSanityAssetRowsAtomically.
        const upstream = await fetchSanityAssetSafe(client, sanityAssetId, fetchCache)
        if (upstream.status !== 'missing') {
          result.ignored += 1
          payload.logger?.warn?.(
            `Sanity webhook skipped media delete for asset ${sanityAssetId}: upstream status ${upstream.status}`
          )
          continue
        }

        const outcome = await deleteSanityAssetRowsAtomically({
          payload,
          client,
          collectionSlug,
          sanityAssetId,
          req,
        })
        if (outcome.kind === 'kept') {
          result.ignored += 1
          payload.logger?.warn?.(
            `Sanity webhook kept media for asset ${sanityAssetId}: ${outcome.reason}`
          )
          continue
        }
        if (outcome.kind === 'failed') {
          result.errors += 1
          payload.logger?.error?.(
            `Sanity webhook failed to delete media for asset ${sanityAssetId}: ${
              outcome.error instanceof Error
                ? errorMessage(outcome.error)
                : 'Unknown webhook processing error'
            }`
          )
          continue
        }
      } else {
        await markMediaBySanityAssetId({
          payload,
          collectionSlug,
          sanityAssetId,
          syncStatus: 'deleted',
          req,
        })
      }

      result.deleted += 1
    } catch (error) {
      result.errors += 1
      payload.logger?.error?.(
        `Sanity webhook failed to process deleted asset ${sanityAssetId}: ${
          error instanceof Error ? errorMessage(error) : 'Unknown webhook processing error'
        }`
      )
    }
  }

  for (const sanityAssetId of [...createdIds, ...updatedIds]) {
    try {
      const fetchResult = await fetchSanityAssetSafe(client, sanityAssetId, fetchCache)

      if (fetchResult.status !== 'available') {
        await markMediaBySanityAssetId({
          payload,
          collectionSlug,
          sanityAssetId,
          syncStatus: fetchResult.status,
          req,
        })
        result.ignored += 1
        continue
      }

      const matches = await findAllMediaBySanityAssetId({
        payload,
        collectionSlug,
        sanityAssetId,
        req,
      })

      if (matches.length === 0) {
        result.ignored += 1
        continue
      }

      let syncedAny = false

      for (const { id } of matches) {
        try {
          const doc = await payload.findByID({
            collection: collectionSlug,
            depth: 0,
            id,
            overrideAccess: true,
            disableErrors: true,
            req,
          })

          if (doc == null) continue

          // SAFETY: webhook findByID returns media rows with Sanity adapter fields
          const mediaDoc = doc as PayloadMediaDraft & { id?: PayloadDocumentId }
          if (!isPayloadDocumentId(mediaDoc.id)) continue

          const patch = {
            ...mediaPatchFromSanityAsset(fetchResult.asset),
            ...mergeMediaSync(mediaDoc, {
              status: 'available',
              checkedAt: new Date().toISOString(),
              errorAt: null,
            }),
          }

          await payload.update({
            collection: collectionSlug,
            id: mediaDoc.id,
            data: patch,
            depth: 0,
            overrideAccess: true,
            req,
          })

          syncedAny = true
        } catch (error) {
          result.errors += 1
          payload.logger?.error?.(
            `Sanity webhook failed to sync media for asset ${sanityAssetId}: ${
              error instanceof Error ? errorMessage(error) : 'Unknown webhook processing error'
            }`
          )
        }
      }

      if (!syncedAny) {
        result.ignored += 1
        continue
      }

      if (createdIds.includes(sanityAssetId)) {
        result.created += 1
      } else {
        result.updated += 1
      }
    } catch (error) {
      result.errors += 1
      payload.logger?.error?.(
        `Sanity webhook failed to process asset ${sanityAssetId}: ${
          error instanceof Error ? errorMessage(error) : 'Unknown webhook processing error'
        }`
      )
    }
  }

  return result
}
