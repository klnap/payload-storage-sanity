import { mediaTypeFromMimeType } from '@/core/asset-kind'
import { type CollectionBeforeChangeHook, type PayloadRequest, ValidationError } from 'payload'
import { isUnsetSyncStatus } from '@/assets/sync/status'
import { readMediaSync } from '@/assets/sync/assetSync'
import { readSyncTarget, StaleMediaSyncError } from '@/payload/sync/writeSyncForAsset'
import type { SanityMediaDocument, SanityPersistedAssetGroup } from '@/assets/document'
import { clearStaleCloudStorageUploadContext, hasIncomingUploadSizes } from '../uploadContext'
import { mergeSanityGroupOnUpdate } from '../mergePersistedAsset'
import { SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY } from '@/payload/fields/assetFields'
import { isNativeMediaRestore } from '@/payload/internalRequestMarkers'
import { lockMediaRow } from '@/payload/lifecycle/asset-lock/assetRowLock'
import {
  measureUploadBytes,
  sanityAssetHashFromId,
  lockSanityAssetHash,
} from '@/payload/lifecycle/asset-lock'
import {
  isCloudStorageUpstreamMetadataUpdate,
  isFocalOnlyUploadEdits,
  uploadEditsRequireBytesReuploadFromRequest,
} from '@/payload/lifecycle/update'
import { readClientUploadContext } from '@/payload/upload-transport/clientUploadContext'
import { getSanityAssetId } from '@/sanity/assets'

export const SANITY_MEDIA_REPROCESS_CONTEXT_KEY = 'sanityMediaReprocessed' as const

export function createSanityMediaPersistUpstreamBeforeChangeHook(
  mediaCollectionSlug?: string,
  serializeImageCrop = false
): CollectionBeforeChangeHook {
  return async ({ data, operation, originalDoc, req }) => {
    if (!data || operation !== 'update') {
      return data
    }

    const postgres = /postgres/.test(req.payload?.db?.packageName ?? '')
    const hasPostgresTransaction = postgres && req.transactionID != null
    const syncTarget = readSyncTarget(req)
    let lockedMedia: SanityMediaDocument | null = null
    if (syncTarget && mediaCollectionSlug) {
      const id = (originalDoc as SanityMediaDocument | undefined)?.id
      if (id == null) throw new StaleMediaSyncError()
      if (postgres && !(await lockMediaRow(req, id, syncTarget.tryLock))) {
        // Atomic deletion already holds the asset hash lock. Roll back instead of
        // waiting on a replacement that could itself be waiting on that hash.
        throw new Error('Media is being replaced. Retry synchronization.')
      }
      lockedMedia = (await req.payload.findByID({
        collection: mediaCollectionSlug as never,
        depth: 0,
        id,
        overrideAccess: true,
        disableErrors: true,
        req,
      })) as SanityMediaDocument | null
      if (
        getSanityAssetId(lockedMedia) !== syncTarget.assetId ||
        (syncTarget.posterAssetId &&
          lockedMedia?.poster?.sanity?.asset?._id !== syncTarget.posterAssetId)
      )
        throw new StaleMediaSyncError()
    }

    if (isNativeMediaRestore(req)) {
      const previous = originalDoc as SanityMediaDocument | undefined
      const restoringVideo =
        mediaTypeFromMimeType(previous?.mimeType) === 'video' ||
        mediaTypeFromMimeType((data as SanityMediaDocument).mimeType) === 'video' ||
        Boolean(
          previous?.poster?.sanity?.asset || (data as SanityMediaDocument).poster?.sanity?.asset
        )
      if (restoringVideo) {
        const id = previous?.id ?? (data as SanityMediaDocument).id
        if (id == null || !(await lockMediaRow(req, id))) {
          throw new Error('Video version restoration requires a transaction-scoped media row lock.')
        }
      }
      if (
        !restoringVideo &&
        (serializeImageCrop || hasPostgresTransaction) &&
        previous?.id != null
      ) {
        await lockMediaRow(req, previous.id)
      }
      return data
    }

    if (isCloudStorageUpstreamMetadataUpdate(req, data)) {
      return data
    }

    const focalOnly = isFocalOnlyUploadEdits(req, { data, originalDoc })
    const bytesReprocess = uploadEditsRequireBytesReuploadFromRequest(req, {
      data,
      originalDoc,
    })
    const hasNewBytes = Boolean(req.file?.data?.length)
    const hasSizes = hasIncomingUploadSizes(req)
    const hasExternalUpload = readClientUploadContext(req) != null
    let hasIncomingFile = hasNewBytes || hasSizes || bytesReprocess || hasExternalUpload

    if (focalOnly) {
      hasIncomingFile = false
    }

    if (!hasIncomingFile) {
      clearStaleCloudStorageUploadContext(req)
      if (!req.context) {
        req.context = {}
      }
      req.context.skipCloudStorage = true
    } else {
      if (!req.context) {
        req.context = {}
      }
      req.context[SANITY_MEDIA_REPROCESS_CONTEXT_KEY] = true

      const ctx = req.context as { _payloadCloudStorage?: { file?: PayloadRequest['file'] } }
      if (!hasNewBytes && ctx?._payloadCloudStorage?.file?.data?.length) {
        req.file = ctx._payloadCloudStorage.file
      }
    }

    const previous = lockedMedia ?? (originalDoc as SanityMediaDocument | undefined)
    if (!previous) {
      return data
    }
    if (hasIncomingFile && req.file && hasPostgresTransaction && !hasExternalUpload) {
      const newHash = (await measureUploadBytes(req.file)).hash
      const hashes = [newHash, getSanityAssetId(previous)]
        .map((id) => (id?.length === 40 ? id : sanityAssetHashFromId(id ?? '')))
        .filter((hash): hash is string => hash !== null)
        .sort()
      for (const hash of new Set(hashes)) {
        if (!(await lockSanityAssetHash(req, hash))) {
          throw new Error('Media replacement requires a transaction-scoped asset lock.')
        }
      }
    }
    if (
      (serializeImageCrop || hasPostgresTransaction) &&
      previous.id != null &&
      (hasIncomingFile || hasExternalUpload)
    ) {
      await lockMediaRow(req, previous.id)
    }

    const expectedPosterSourceAssetId = req.context?.[SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY]
    const posterWrite = typeof expectedPosterSourceAssetId === 'string'
    if (
      posterWrite ||
      (hasIncomingFile &&
        (mediaTypeFromMimeType(previous.mimeType) === 'video' || previous.poster?.sanity?.asset))
    ) {
      if (!req.payload?.db) {
        if (posterWrite) {
          throw new Error('Poster updates require the Payload database transaction.')
        }
      } else if (previous.id == null) {
        throw new Error('Video media updates require a persisted media ID.')
      } else {
        const locked = await lockMediaRow(req, previous.id)
        if (posterWrite) {
          if (!locked || !mediaCollectionSlug) {
            throw new Error('Poster updates require a transaction-scoped media row lock.')
          }
          const current = (await req.payload.findByID({
            collection: mediaCollectionSlug as never,
            depth: 0,
            id: previous.id,
            overrideAccess: true,
            req,
          })) as SanityMediaDocument
          if (
            mediaTypeFromMimeType(current?.mimeType) !== 'video' ||
            getSanityAssetId(current) !== expectedPosterSourceAssetId
          ) {
            throw new ValidationError({
              errors: [
                {
                  message: 'The source video changed before poster finalization.',
                  path: 'poster',
                },
              ],
            })
          }
        }
      }
    }

    let next = data as SanityMediaDocument

    if (!hasIncomingFile) {
      const mergedSanity = mergeSanityGroupOnUpdate(
        data.sanity as SanityPersistedAssetGroup | undefined,
        previous.sanity
      )

      if (mergedSanity) {
        next = { ...next, sanity: mergedSanity }
      }

      if (next.mimeType !== undefined) next = { ...next, mimeType: previous.mimeType ?? null }

      if (next.poster === null) {
        next = { ...next, poster: { sanity: { asset: null }, timestamp: null } }
      } else if (previous.poster != null) {
        next = {
          ...next,
          poster: {
            ...previous.poster,
            ...next.poster,
            sanity:
              next.poster?.sanity === null
                ? { asset: null }
                : { ...previous.poster.sanity, ...next.poster?.sanity },
          },
        }
      }

      const scalarFileFields = ['filename', 'focalX', 'focalY', 'prefix'] as const
      for (const key of scalarFileFields) {
        const nextVal = next[key]
        const prevVal = previous[key]
        if ((nextVal == null || nextVal === '') && prevVal != null && prevVal !== '') {
          next = { ...next, [key]: prevVal }
        }
      }
    }

    if (hasIncomingFile && previous.poster != null) {
      next = {
        ...next,
        poster: { sanity: { asset: null }, timestamp: null },
      }
    }

    if (
      isUnsetSyncStatus(data.sync?.status) &&
      previous.sync?.status != null &&
      !isUnsetSyncStatus(previous.sync.status)
    ) {
      next = {
        ...next,
        sync: {
          ...readMediaSync(previous),
          ...readMediaSync(next),
          status: previous.sync.status,
        },
      }
    }

    return next as typeof data
  }
}
