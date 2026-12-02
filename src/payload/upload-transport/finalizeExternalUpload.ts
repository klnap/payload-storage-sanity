import type { SanityClient } from '@sanity/client'
import type { CollectionAfterChangeHook } from 'payload'
import type { SanityMediaDocument } from '@/assets/document'
import type { SanityMediaFolderOption, SanityMediaFolders, UploadTransport } from '@/core/config'
import { classifyMedia } from '@/core/config'
import type { JsonObject } from '@/core/contracts'
import { isDraftUpdate } from '@/payload/document/draftStatus'
import { finalizeSanityUpload } from '@/payload/lifecycle/upload/finalizeSanityUpload'
import type { SanityAsset } from '@/sanity/assets'
import { verifyFinalizableSanityUploadContext } from '../../transports/protocol'
import { readClientUploadContext } from './clientUploadContext'
import { authorizeUploadRequest } from './endpoints'
import { readSanityAssetSignature } from './readAssetSignature'
import { getSanityAssetId } from '@/sanity/assets'
import { lockSanityAssetHash, sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'
import {
  SANITY_UPLOAD_FINALIZATION_SUFFIX,
  SANITY_UPLOAD_SESSION_COLLECTION,
} from './sessionCollection'

function recordMatches(
  record: Record<string, unknown>,
  claims: Awaited<ReturnType<typeof verifyFinalizableSanityUploadContext>>['ticket'],
  docId: string | number
): boolean {
  return (
    record.kind === 'finalization' &&
    record.nonce === claims.nonce &&
    record.subject === claims.subject &&
    record.collection === claims.collection &&
    record.operation === claims.operation &&
    record.documentId === String(docId) &&
    (record.role ?? undefined) === claims.role &&
    (record.posterTimestamp ?? undefined) === claims.posterTimestamp &&
    (record.sourceAssetId ?? undefined) === claims.sourceAssetId &&
    record.projectId === claims.projectId &&
    record.dataset === claims.dataset
  )
}

export function createSanityExternalUploadAfterChangeHook({
  cdnBaseUrl,
  client,
  dataset,
  dedupeUploads,
  folder,
  folders,
  maxSizeFor,
  projectId,
  transport,
}: {
  cdnBaseUrl?: string
  client: SanityClient
  dataset: string
  dedupeUploads: boolean
  folder?: SanityMediaFolderOption
  folders?: false | SanityMediaFolders
  maxSizeFor: (mimeType: string, filename: string) => number | undefined
  projectId: string
  transport: UploadTransport
}): CollectionAfterChangeHook {
  return async ({ collection, doc, operation, previousDoc, req }) => {
    if (req.context?.skipCloudStorage) return
    const uploadContext = readClientUploadContext(req)
    if (uploadContext == null) return

    const { receipt, ticket } = await verifyFinalizableSanityUploadContext(
      uploadContext,
      transport.secret,
      { audience: transport.endpoint, maxSizeBytes: transport.maxSizeBytes }
    )
    const collectionSlug = collection.slug
    const documentId = doc.id
    if (
      !req.user ||
      `${req.user.collection ?? ''}:${String(req.user.id)}` !== ticket.subject ||
      ticket.collection !== collectionSlug ||
      ticket.operation !== operation ||
      ticket.role === 'poster' ||
      ticket.projectId !== projectId ||
      ticket.dataset !== dataset ||
      (operation === 'update' && String(ticket.documentId) !== String(documentId)) ||
      (operation !== 'create' && operation !== 'update')
    ) {
      throw new Error('External upload ticket does not authorize this media operation.')
    }

    const authorized = await authorizeUploadRequest(req, {
      collection: collectionSlug,
      documentId: operation === 'update' ? documentId : undefined,
      filename: ticket.filename,
      mimeType: ticket.mimeType,
      operation,
      size: ticket.size,
    })
    if (!authorized) {
      throw new Error('Not authorized to finalize this media upload.')
    }

    const claim = await req.payload.findByID({
      collection: SANITY_UPLOAD_SESSION_COLLECTION as never,
      depth: 0,
      disableErrors: true,
      id: ticket.nonce,
      overrideAccess: true,
      req,
    })
    if (
      claim?.kind !== 'claim' ||
      claim.subject !== ticket.subject ||
      claim.collection !== ticket.collection ||
      claim.operation !== ticket.operation ||
      // PostgreSQL returns null for optional fields omitted from the signed ticket.
      (claim.role ?? undefined) !== ticket.role ||
      (claim.posterTimestamp ?? undefined) !== ticket.posterTimestamp ||
      (claim.sourceAssetId ?? undefined) !== ticket.sourceAssetId ||
      claim.projectId !== ticket.projectId ||
      claim.dataset !== ticket.dataset ||
      claim.size !== ticket.size ||
      claim.maxSize !== ticket.maxSize
    ) {
      throw new Error('External upload has no matching durable claim.')
    }

    const finalizationId = `${ticket.nonce}${SANITY_UPLOAD_FINALIZATION_SUFFIX}`
    // Payload rolls back the shared transaction when a findByID throws NotFound.
    const priorFinalization = await req.payload.findByID({
      collection: SANITY_UPLOAD_SESSION_COLLECTION as never,
      depth: 0,
      disableErrors: true,
      id: finalizationId,
      overrideAccess: true,
      req,
    })
    if (priorFinalization) {
      if (!recordMatches(priorFinalization, ticket, documentId)) {
        throw new Error('External upload ticket was already finalized for another document.')
      }
      const result = priorFinalization.result
      return result && typeof result === 'object' && !Array.isArray(result)
        ? ({ ...doc, ...(result as Partial<SanityMediaDocument>) } as typeof doc)
        : doc
    }
    if (req.transactionID == null) {
      throw new Error('External upload finalization requires an active Payload transaction.')
    }
    const hashes = [
      sanityAssetHashFromId(receipt.assetId),
      sanityAssetHashFromId(getSanityAssetId(previousDoc as SanityMediaDocument) ?? ''),
    ]
      .filter((hash): hash is string => hash !== null)
      .sort()
    for (const hash of new Set(hashes)) {
      if (!(await lockSanityAssetHash(req, hash))) {
        throw new Error('External upload finalization requires a transaction-scoped asset lock.')
      }
    }

    const raw = await client.getDocument<SanityAsset>(receipt.assetId)
    if (!raw || raw._id !== receipt.assetId || raw.size !== receipt.size) {
      throw new Error('Sanity asset does not match the signed upload receipt.')
    }
    const asset = raw as SanityAsset
    const actualFilename = asset.originalFilename || ticket.filename
    const classification = classifyMedia({
      mimeType: ticket.mimeType,
      filename: actualFilename,
      signature: await readSanityAssetSignature(asset, cdnBaseUrl),
    })
    if (classification.mimeType !== asset.mimeType) {
      throw new Error('Sanity asset MIME type does not match its uploaded content.')
    }
    if (asset.size > (maxSizeFor(asset.mimeType, actualFilename) ?? transport.maxSizeBytes)) {
      throw new Error('Sanity asset exceeds the configured media size limit.')
    }

    const patch = await finalizeSanityUpload({
      asset,
      cdnBaseUrl,
      client,
      collection,
      data: doc as unknown as Parameters<typeof finalizeSanityUpload>[0]['data'],
      dedupeUploads,
      file: { filename: ticket.filename, mimeType: asset.mimeType },
      folder,
      folders,
      mediaType: classification.mediaType,
      raw: raw as unknown as JsonObject,
      req,
    })
    const result = JSON.parse(JSON.stringify(patch)) as Record<string, unknown>
    const recordData = {
      id: finalizationId,
      kind: 'finalization' as const,
      nonce: ticket.nonce,
      subject: ticket.subject,
      collection: ticket.collection,
      operation: ticket.operation,
      documentId: String(documentId),
      ...(ticket.role === undefined ? {} : { role: ticket.role }),
      ...(ticket.posterTimestamp === undefined ? {} : { posterTimestamp: ticket.posterTimestamp }),
      ...(ticket.sourceAssetId === undefined ? {} : { sourceAssetId: ticket.sourceAssetId }),
      projectId: ticket.projectId,
      dataset: ticket.dataset,
      audience: ticket.audience,
      filename: ticket.filename,
      mimeType: ticket.mimeType,
      size: ticket.size,
      maxSize: ticket.maxSize,
      issuedAt: ticket.issuedAt,
      expiresAt: ticket.expiresAt,
      assetId: receipt.assetId,
      result,
    }
    // If a concurrent write wins the unique key, Payload rolls back this save.
    await req.payload.create({
      collection: SANITY_UPLOAD_SESSION_COLLECTION as never,
      data: recordData,
      overrideAccess: true,
      req,
    })

    const priorSkipCloudStorage = req.context?.skipCloudStorage
    req.context = { ...req.context, skipCloudStorage: true }
    let updatedAt = doc.updatedAt
    try {
      const saved = await req.payload.update({
        collection: collectionSlug as never,
        data: patch,
        depth: 0,
        draft: isDraftUpdate(doc._status, req),
        id: documentId,
        req,
      })
      updatedAt = saved?.updatedAt ?? updatedAt
    } finally {
      if (req.context) {
        if (priorSkipCloudStorage === undefined) delete req.context.skipCloudStorage
        else req.context.skipCloudStorage = priorSkipCloudStorage
      }
    }
    return { ...doc, ...patch, updatedAt }
  }
}
