import { type CollectionBeforeChangeHook, type PayloadRequest, ValidationError } from 'payload'
import { isUnsetSyncStatus, readMediaSync } from '@/features/asset-sync'
import type { SanityMediaDocument, SanityPersistedAssetGroup } from '@/features/media/document'
import {
  clearStaleCloudStorageUploadContext,
  hasIncomingUploadSizes,
  mergeSanityGroupOnUpdate,
} from '@/features/media/document'
import { SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY } from '@/features/media/fields'
import { isNativeMediaRestore } from '@/features/media/internalRequestMarkers'
import { lockMediaRow } from '@/features/media/lifecycle/asset-lock/mediaRowLock'
import {
  isCloudStorageUpstreamMetadataUpdate,
  isFocalOnlyUploadEdits,
  uploadEditsRequireBytesReuploadFromRequest,
} from '@/features/media/lifecycle/update'
import { readClientUploadContext } from '@/features/media/upload-transport/finalizeExternalUpload'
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

    if (isNativeMediaRestore(req)) {
      const previous = originalDoc as SanityMediaDocument | undefined
      const restoringVideo =
        previous?.mediaMetadata?.mediaType === 'video' ||
        (data as SanityMediaDocument).mediaMetadata?.mediaType === 'video'
      if (restoringVideo) {
        const id = previous?.id ?? (data as SanityMediaDocument).id
        if (id == null || !(await lockMediaRow(req, id))) {
          throw new Error('Video version restoration requires a transaction-scoped media row lock.')
        }
      }
      if (!restoringVideo && serializeImageCrop && previous?.id != null) {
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
    let hasIncomingFile = hasNewBytes || hasSizes || bytesReprocess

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

    const previous = originalDoc as SanityMediaDocument | undefined
    if (!previous) {
      return data
    }
    if (
      serializeImageCrop &&
      previous.id != null &&
      (hasIncomingFile || readClientUploadContext(req) != null)
    ) {
      await lockMediaRow(req, previous.id)
    }

    const expectedPosterSourceAssetId = req.context?.[SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY]
    const posterWrite = typeof expectedPosterSourceAssetId === 'string'
    if (posterWrite || (previous.mediaMetadata?.mediaType === 'video' && hasIncomingFile)) {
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
            current.mediaMetadata?.mediaType !== 'video' ||
            getSanityAssetId(current) !== expectedPosterSourceAssetId
          ) {
            throw new ValidationError({
              errors: [
                {
                  message: 'The source video changed before poster finalization.',
                  path: 'mediaMetadata.poster',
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

      if (previous.mediaMetadata != null) {
        const previousPoster = previous.mediaMetadata.poster
        const incomingPoster = next.mediaMetadata?.poster
        next = {
          ...next,
          mediaMetadata: {
            ...previous.mediaMetadata,
            ...(next.mediaMetadata ?? {}),
            poster:
              incomingPoster === undefined
                ? previousPoster
                : incomingPoster === null
                  ? { asset: null, timestamp: null }
                  : previousPoster == null
                    ? incomingPoster
                    : { ...previousPoster, ...incomingPoster },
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

    if (hasIncomingFile && previous.mediaMetadata?.poster != null) {
      next = {
        ...next,
        mediaMetadata: {
          ...(next.mediaMetadata ?? {}),
          poster: { asset: null, timestamp: null },
        },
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
