import { APIError, type PayloadRequest } from 'payload'
import type { SanityMediaDocument } from '@/assets/document'
import { matchesPosterTarget } from '@/assets/poster'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { mediaRequestText } from '@/core/i18n/translate'
import { lockSanityAssetHash, sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'
import { lockMediaRow } from '@/payload/lifecycle/asset-lock/assetRowLock'
import { lockProcessing, NATIVE_AUDIENCE } from '@/payload/upload-transport/nativeEvidence'
import {
  SANITY_UPLOAD_FINALIZATION_SUFFIX,
  SANITY_UPLOAD_SESSION_COLLECTION,
} from '@/payload/upload-transport/sessionCollection'
import { getSanityAssetFromMedia, getSanityAssetId, type SanityImageAsset } from '@/sanity/assets'
import type { PosterOptions } from './options'
import { persistPoster } from './persistPoster'
import { assignPosterFolder } from './uploadPosterImage'

const sessions = SANITY_UPLOAD_SESSION_COLLECTION as never
export const isNativePosterDraft = (value: object): value is { operationId: string } =>
  'operationId' in value &&
  typeof value.operationId === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value.operationId)

export async function finalizeNativePoster({
  req,
  options,
  operationId,
  doc,
  previousDoc,
  operation,
}: {
  req: PayloadRequest
  options: PosterOptions
  operationId: string
  doc: SanityMediaDocument & { id: string | number; updatedAt?: unknown }
  previousDoc?: SanityMediaDocument & { updatedAt?: unknown }
  operation: 'create' | 'update'
}) {
  const stale = () => new APIError(mediaRequestText(req, K.posterSaveStaleSelection), 409)
  if (!req.user || !(await lockMediaRow(req, doc.id)) || !(await lockProcessing(req, operationId)))
    throw stale()
  const record = await req.payload.findByID({
    collection: sessions,
    id: operationId,
    overrideAccess: true,
    depth: 0,
    disableErrors: true,
    req,
  })
  const data = record?.result as
    | {
        guard?: { updatedAt: unknown; assetId?: string }
        sourceHash?: string
        sourceSize?: number
      }
    | undefined
  const sourceId = getSanityAssetId(doc)
  const { projectId, dataset } = options.client.config()
  if (
    !sourceId ||
    !data ||
    !record ||
    record.audience !== NATIVE_AUDIENCE ||
    record.kind !== 'claim' ||
    record.role !== 'poster' ||
    record.expiresAt <= Date.now() ||
    record.subject !== `${req.user.collection ?? ''}:${String(req.user.id)}` ||
    record.projectId !== projectId ||
    record.dataset !== dataset ||
    record.collection !== options.collectionSlug ||
    record.operation !== operation ||
    (operation === 'update' &&
      (String(doc.id) !== record.documentId ||
        previousDoc?.updatedAt !== data.guard?.updatedAt ||
        getSanityAssetId(previousDoc) !== (data.guard?.assetId ?? null))) ||
    data.sourceHash !== getSanityAssetFromMedia(doc)?.sha1hash ||
    data.sourceSize !== doc.filesize ||
    (record.processingSourceAssetId && record.processingSourceAssetId !== sourceId) ||
    !matchesPosterTarget(doc, sourceId, record.posterTimestamp)
  )
    throw stale()
  const hash = sanityAssetHashFromId(record.assetId)
  if (!hash || !(await lockSanityAssetHash(req, hash))) throw stale()
  const asset = await options.client.getDocument<SanityImageAsset>(record.assetId)
  if (
    !asset ||
    asset._id !== record.assetId ||
    asset._type !== 'sanity.imageAsset' ||
    asset.sha1hash !== hash ||
    asset.mimeType !== 'image/jpeg'
  )
    throw stale()
  await req.payload.create({
    collection: sessions,
    req,
    overrideAccess: true,
    data: {
      ...record,
      id: operationId + SANITY_UPLOAD_FINALIZATION_SUFFIX,
      documentId: String(doc.id),
      kind: 'finalization',
    },
  })
  await assignPosterFolder(options, asset._id)
  const saved = await persistPoster({
    asset,
    collectionSlug: options.collectionSlug,
    documentId: doc.id,
    req,
    sourceAssetId: sourceId,
    timestamp: record.posterTimestamp,
    onCreate: operation === 'create',
  })
  return {
    ...doc,
    updatedAt: saved.updatedAt ?? doc.updatedAt,
    poster: { sanity: { asset }, timestamp: record.posterTimestamp },
  }
}
