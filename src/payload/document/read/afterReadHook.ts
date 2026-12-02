import type { CollectionAfterReadHook, CollectionBeforeReadHook } from 'payload'
import { resolvePublicUrl } from '@/assets/delivery'
import type { SanityMediaDocument } from '@/assets/document'
import { isUnavailableSyncStatus } from '@/assets/sync/status'
import { mediaTypeFromMimeType } from '@/core/asset-kind'
import { normalizeLocalizedAltGroup } from '@/payload/fields/normalizeAssetAlt'
import { resolvePopulateRequestLocale } from '@/payload/populate/metadata/resolvePopulateRequestLocale'
import { applyPopulatePreset } from '@/payload/populate/options/applyPopulatePreset'
import { shouldApplyDefaultPopulate } from '@/payload/populate/options/shouldApplyDefaultPopulate'
import { shouldMorphMediaPopulate } from '@/payload/populate/requestContext'
import { sanitizeMediaDocument } from '../sanitizeDocument'
import { hydrateMediaOnRead } from './hydrateReadUrls'

const privateSnapshots = new WeakMap<
  object,
  Pick<SanityMediaDocument, 'sanity' | 'sync' | 'poster'>
>()

/** Keep restricted Sanity snapshots available to the server-side normalized projection only. */
export const captureSanitySnapshotRead: CollectionBeforeReadHook = ({ doc }) => {
  const asset = doc as SanityMediaDocument
  privateSnapshots.set(doc, { sanity: asset.sanity, sync: asset.sync, poster: asset.poster })
  return doc
}

export type CreateSanityMediaAfterReadHookArgs = {
  collectionSlug: string
  cdnBaseUrl?: string
  resolvedPreset: string
  localPopulate?: boolean
  includeImageDetails?: boolean
  localizedAltGroup?: boolean
  useVideoPosterThumbnail?: boolean
}

export function createSanityMediaAfterReadHook(
  args: CreateSanityMediaAfterReadHookArgs
): CollectionAfterReadHook {
  return ({ doc, req, context, findMany }) => {
    if (!doc) return doc

    const shouldApplyNestedPopulate = shouldApplyDefaultPopulate({
      req,
      context,
      collectionSlug: args.collectionSlug,
      findMany,
      localPopulate: args.localPopulate,
    })
    const willMorph = shouldMorphMediaPopulate({
      context,
      configPreset: args.resolvedPreset,
      mediaCollectionSlug: args.collectionSlug,
      req,
      shouldApplyNestedPopulate,
    })

    const filteredDocument = doc as SanityMediaDocument
    const captured = privateSnapshots.get(doc)
    privateSnapshots.delete(doc)

    const asset = {
      ...filteredDocument,
      ...(captured && {
        sanity: captured.sanity ?? filteredDocument.sanity,
        sync: captured.sync ?? filteredDocument.sync,
        poster: captured.poster ?? filteredDocument.poster,
      }),
    }
    const hydrated = hydrateMediaOnRead(sanitizeMediaDocument(asset), args.cdnBaseUrl)
    const alt = args.localizedAltGroup
      ? normalizeLocalizedAltGroup(filteredDocument.alt, true)
      : filteredDocument.alt

    if (willMorph) {
      const populatedAsset = applyPopulatePreset({ ...hydrated, alt }, args.resolvedPreset, {
        cdnBaseUrl: args.cdnBaseUrl,
        locale: resolvePopulateRequestLocale(req),
        includeImageDetails: args.includeImageDetails,
      })
      if (populatedAsset != null) return populatedAsset as typeof doc
    }

    let thumbnailURL = hydrated.thumbnailURL
    if (
      args.useVideoPosterThumbnail &&
      mediaTypeFromMimeType(filteredDocument.mimeType) === 'video'
    ) {
      // The native upload field uses this image URL even for videos. Only use the
      // poster exposed by Payload field access, never the private snapshot.
      const poster = filteredDocument.poster?.sanity?.asset
      const posterSync = hydrated.sync?.poster
      const unavailable =
        isUnavailableSyncStatus(hydrated.sync?.status) ||
        (posterSync?.assetId === poster?._id && isUnavailableSyncStatus(posterSync?.status))
      thumbnailURL =
        !unavailable && poster?._type === 'sanity.imageAsset'
          ? resolvePublicUrl(
              { sanity: { asset: poster } },
              {
                cdnBaseUrl: args.cdnBaseUrl,
                transform: { width: 240, fit: 'max', autoFormat: true },
              }
            )
          : null
    }

    return {
      ...sanitizeMediaDocument(filteredDocument),
      ...(args.localizedAltGroup && { alt }),
      url: hydrated.url,
      thumbnailURL,
    } as typeof doc
  }
}
