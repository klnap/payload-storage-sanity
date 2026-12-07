import { Buffer } from 'node:buffer'
import {
  APIError,
  type CollectionAfterChangeHook,
  type CollectionBeforeChangeHook,
  type PayloadRequest,
} from 'payload'
import type { SanityMediaDocument } from '@/assets/document'
import { hasPosterSignature, matchesPosterTarget, posterUploadFilename } from '@/assets/poster'
import { MAX_POSTER_DRAFT_BYTES, POSTER_DRAFT_FIELD, type PosterDraft } from '@/core/contracts'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { mediaRequestText } from '@/core/i18n/translate'
import { lockSanityAssetHash, sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'
import { lockMediaRow } from '@/payload/lifecycle/asset-lock/assetRowLock'
import { hashFileContent } from '@/payload/lifecycle/dedupe/contentHash'
import { readClientUploadContext } from '@/payload/upload-transport/clientUploadContext'
import { getSanityAssetFromMedia, getSanityAssetId } from '@/sanity/assets'
import { finalizeNativePoster, isNativePosterDraft } from './nativePosterDraft'
import type { PosterOptions } from './options'
import { persistPoster, readVideoDocument } from './persistPoster'
import { bindPosterToVideoUpload } from './uploadBinding'
import { assignPosterFolder, uploadPosterImage } from './uploadPosterImage'

export function createPosterDraftHooks(options: PosterOptions): {
  prepare: CollectionBeforeChangeHook
  finalize: CollectionAfterChangeHook
} {
  const pending = new WeakMap<PayloadRequest, { bytes: Buffer; draft: PosterDraft }>()
  const staged = new WeakMap<PayloadRequest, { operationId: string; withUpload: boolean }>()
  const limit = Math.min(MAX_POSTER_DRAFT_BYTES, options.maxSizeBytes)

  return {
    prepare: ({ data, operation, req }) => {
      const value: unknown = data[POSTER_DRAFT_FIELD]
      if (value == null) return data
      delete data[POSTER_DRAFT_FIELD]
      if (!req.user || (operation !== 'create' && operation !== 'update')) {
        throw new APIError(mediaRequestText(req, K.posterSaveForbidden), 403)
      }
      if (typeof value !== 'object')
        throw new APIError(mediaRequestText(req, K.posterSaveInvalidSelection), 400)
      if (isNativePosterDraft(value)) {
        staged.set(req, {
          operationId: value.operationId,
          withUpload: Boolean(req.file || readClientUploadContext(req)),
        })
        return data
      }
      const { jpeg, timestamp, sourceAssetId, fileSize, sourceHash } = value as Record<
        string,
        unknown
      >
      if (
        typeof jpeg !== 'string' ||
        jpeg.length > Math.ceil(limit / 3) * 4 ||
        !/^[a-z0-9+/]+={0,2}$/i.test(jpeg) ||
        typeof timestamp !== 'number' ||
        !Number.isFinite(timestamp) ||
        (sourceHash !== undefined &&
          (typeof sourceHash !== 'string' || !/^[a-f0-9]{40}$/.test(sourceHash))) ||
        timestamp < 0
      )
        throw new APIError(mediaRequestText(req, K.posterSaveInvalidSelection), 400)
      const bytes = Buffer.from(jpeg, 'base64')
      if (bytes.length > limit || !hasPosterSignature('image/jpeg', bytes)) {
        throw new APIError(mediaRequestText(req, K.posterSaveUnsupportedImage), 400)
      }
      const clientUploadContext = readClientUploadContext(req)
      const hasUpload = Boolean(req.file || clientUploadContext)
      const binding: { sourceAssetId: string } | { fileSize: number; sourceHash: string } | null =
        typeof sourceAssetId === 'string' &&
        /^file-[a-z0-9]+-[a-z0-9]+$/i.test(sourceAssetId) &&
        !hasUpload &&
        operation === 'update'
          ? { sourceAssetId }
          : typeof fileSize === 'number' &&
              Number.isSafeInteger(fileSize) &&
              fileSize > 0 &&
              typeof sourceHash === 'string' &&
              hasUpload
            ? { fileSize, sourceHash }
            : null
      if (!binding) throw new APIError(mediaRequestText(req, K.posterSaveWrongVideo), 409)
      if (req.file && !clientUploadContext && 'fileSize' in binding)
        bindPosterToVideoUpload(req, options.collectionSlug, binding)
      pending.set(req, { bytes, draft: { jpeg, timestamp, ...binding } })
      return data
    },
    finalize: async ({ doc, operation, previousDoc, req }) => {
      const prepared = staged.get(req)
      if (prepared) {
        if (req.context?.skipCloudStorage && prepared.withUpload) return doc
        staged.delete(req)
        return finalizeNativePoster({
          req,
          options,
          operationId: prepared.operationId,
          doc,
          previousDoc,
          operation,
        })
      }
      const item = pending.get(req)
      if (!item) return doc
      // A nested metadata write during upload must leave the draft for the outer
      // save. A poster-only save also skips cloud storage but must finalize here.
      if (req.context?.skipCloudStorage && 'fileSize' in item.draft) return doc
      pending.delete(req)
      const sourceAssetId = getSanityAssetId(doc as SanityMediaDocument)
      const sourceHash = getSanityAssetFromMedia(doc as SanityMediaDocument)?.sha1hash
      const { draft, bytes } = item
      if (
        !sourceAssetId ||
        !matchesPosterTarget(doc, sourceAssetId, draft.timestamp) ||
        ('sourceAssetId' in draft
          ? draft.sourceAssetId !== sourceAssetId
          : draft.fileSize !== doc.filesize || draft.sourceHash !== sourceHash)
      )
        throw new APIError(mediaRequestText(req, K.posterSaveStaleSelection), 409)
      if (!(await lockMediaRow(req, doc.id))) {
        throw new APIError(mediaRequestText(req, K.posterSaveTransactionRequired), 400)
      }
      const current = await readVideoDocument(req, options.collectionSlug, doc.id)
      if (!current || getSanityAssetId(current) !== sourceAssetId) {
        throw new APIError(mediaRequestText(req, K.posterSaveVideoChanged), 409)
      }
      const hashes = [
        hashFileContent(bytes),
        sanityAssetHashFromId(current.poster?.sanity?.asset?._id ?? ''),
      ]
        .filter((hash): hash is string => hash !== null)
        .sort()
      for (const hash of new Set(hashes)) {
        if (!(await lockSanityAssetHash(req, hash))) {
          throw new APIError(mediaRequestText(req, K.posterSaveTransactionRequired), 400)
        }
      }
      try {
        const asset = await uploadPosterImage(
          options.client,
          bytes,
          'image/jpeg',
          posterUploadFilename(current, 'image/jpeg')
        )
        if (!asset) {
          throw new Error('Sanity returned an invalid poster asset.')
        }
        await assignPosterFolder(options, asset._id)
        const saved = await persistPoster({
          asset,
          collectionSlug: options.collectionSlug,
          documentId: doc.id,
          onCreate: operation === 'create',
          req,
          sourceAssetId,
          timestamp: draft.timestamp,
        })
        return {
          ...doc,
          updatedAt: saved.updatedAt ?? doc.updatedAt,
          poster: { sanity: { asset }, timestamp: draft.timestamp },
        }
      } catch {
        throw new APIError(mediaRequestText(req, K.posterSaveFailed), 502)
      }
    },
  }
}
