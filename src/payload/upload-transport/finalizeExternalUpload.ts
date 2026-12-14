import type { SanityClient } from '@sanity/client'
import type { CollectionAfterChangeHook } from 'payload'
import type { SanityMediaDocument } from '@/assets/document'
import type { SanityMediaFolderOption, SanityMediaFolders, UploadTransport } from '@/core/config'
import { classifyMedia, resolveSanityMediaFolder } from '@/core/config'
import type { JsonObject } from '@/core/contracts'
import { isDraftUpdate } from '@/payload/document/draftStatus'
import { lockSanityAssetHash, sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'
import { createSanityAssetKey } from '@/payload/lifecycle/assetCleanup/identity'
import { scheduleSanityAssetCleanup } from '@/payload/lifecycle/assetCleanup/runner'
import { finalizeSanityUpload } from '@/payload/lifecycle/upload/finalizeSanityUpload'
import { persistPoster } from '@/payload/posters/persistPoster'
import type { SanityAsset, SanityImageAsset } from '@/sanity/assets'
import { getSanityAssetId } from '@/sanity/assets'
import { assignSanityAssetFolder } from '@/sanity/folders'
import { verifyFinalizableSanityUploadContext } from '../../transports/protocol'
import { readClientUploadContext } from './clientUploadContext'
import { authorizeUploadRequest } from './endpoints'
import { lockProcessing, nativeEvidence } from './nativeEvidence'
import { readSanityAssetSignature } from './readAssetSignature'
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
  assetCleanupEnabled,
  cdnBaseUrl,
  client,
  dataset,
  dedupeUploads,
  folder,
  folders,
  maxSizeFor,
  projectId,
  transport,
  nativeProcessing,
}: {
  assetCleanupEnabled?: boolean
  cdnBaseUrl?: string
  client: SanityClient
  dataset: string
  dedupeUploads: boolean
  folder?: SanityMediaFolderOption
  folders?: false | SanityMediaFolders
  maxSizeFor: (mimeType: string, filename: string) => number | undefined
  projectId: string
  transport?: UploadTransport
  nativeProcessing?: boolean
}): CollectionAfterChangeHook {
  return async ({ collection, doc, operation, previousDoc, req }) => {
    if (req.context?.skipCloudStorage) return
    const uploadContext = readClientUploadContext(req)
    if (uploadContext == null) return

    const prepared = nativeProcessing && nativeEvidence(req, uploadContext)
    const transfer = prepared ? prepared.transport : transport
    if (!transfer) throw new Error('This collection does not accept client uploads.')
    const { receipt, ticket } = await verifyFinalizableSanityUploadContext(
      prepared ? prepared.context : uploadContext,
      transfer.secret,
      { audience: transfer.endpoint, maxSizeBytes: transfer.maxSizeBytes }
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

    if (prepared && !(await lockProcessing(req, ticket.nonce)))
      throw new Error('Prepared upload requires the processing transaction lock.')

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
      claim.maxSize !== ticket.maxSize ||
      (prepared &&
        (claim.audience !== ticket.audience ||
          claim.assetId !== receipt.assetId ||
          claim.expiresAt < Date.now()))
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
      if (prepared) throw new Error('This processing result was already used.')
      if (!recordMatches(priorFinalization, ticket, documentId)) {
        throw new Error('External upload ticket was already finalized for another document.')
      }
      const result = priorFinalization.result
      return result && typeof result === 'object' && !Array.isArray(result)
        ? ({ ...doc, ...(result as Partial<SanityMediaDocument>) } as typeof doc)
        : doc
    }
    const processing = prepared
      ? (claim.result as {
          guard?: { updatedAt?: unknown; assetId?: string }
          width?: number
          height?: number
          externalNonce?: string
          sourceCreatedAt?: string
          poster?: { assetId: string; timestamp: number; sourceAssetId: string }
        })
      : undefined
    if (
      prepared &&
      operation === 'update' &&
      (!processing?.guard ||
        previousDoc?.updatedAt !== processing.guard.updatedAt ||
        (getSanityAssetId(previousDoc as SanityMediaDocument) ?? undefined) !==
          (processing.guard.assetId ?? undefined))
    )
      throw new Error('The original media document changed while processing.')
    if (req.transactionID == null) {
      throw new Error('External upload finalization requires an active Payload transaction.')
    }
    // The source identity was persisted after validating the external receipt.
    const stagedSource =
      assetCleanupEnabled &&
      processing?.externalNonce &&
      typeof claim.processingSourceAssetId === 'string' &&
      claim.processingSourceAssetId !== receipt.assetId
        ? claim.processingSourceAssetId
        : undefined
    const hashes = [
      sanityAssetHashFromId(receipt.assetId),
      sanityAssetHashFromId(stagedSource ?? ''),
      sanityAssetHashFromId(getSanityAssetId(previousDoc as SanityMediaDocument) ?? ''),
      sanityAssetHashFromId(processing?.poster?.assetId ?? ''),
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
      signature: await readSanityAssetSignature(client, asset, cdnBaseUrl),
    })
    if (classification.mimeType !== asset.mimeType) {
      throw new Error('Sanity asset MIME type does not match its uploaded content.')
    }
    if (asset.size > (maxSizeFor(asset.mimeType, actualFilename) ?? transfer.maxSizeBytes)) {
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
    if (processing?.width && processing.height) {
      patch.width = processing.width
      patch.height = processing.height
    }
    if (processing?.externalNonce) {
      const sourceClaim = await req.payload.findByID({
        collection: SANITY_UPLOAD_SESSION_COLLECTION as never,
        id: processing.externalNonce,
        depth: 0,
        disableErrors: true,
        overrideAccess: true,
        req,
      })
      if (
        sourceClaim?.kind !== 'claim' ||
        sourceClaim.subject !== ticket.subject ||
        sourceClaim.collection !== ticket.collection ||
        sourceClaim.operation !== ticket.operation
      )
        throw new Error('The original upload claim is no longer available.')
      await req.payload.create({
        collection: SANITY_UPLOAD_SESSION_COLLECTION as never,
        data: {
          ...sourceClaim,
          id: processing.externalNonce + SANITY_UPLOAD_FINALIZATION_SUFFIX,
          kind: 'finalization',
          documentId: String(documentId),
          result: null,
        },
        overrideAccess: true,
        req,
      })
      // Sanity deduplicates by content. A source already present before this transfer
      // is outside its cleanup scope, even when the transferred bytes match.
      if (
        stagedSource &&
        typeof processing.sourceCreatedAt === 'string' &&
        Date.parse(processing.sourceCreatedAt) >= sourceClaim.issuedAt
      ) {
        const assetKey = createSanityAssetKey(projectId, dataset, stagedSource)
        if (!assetKey) throw new Error('The original upload claim has an invalid asset identity.')
        // Commit the candidate with the final document. Active processing claims keep
        // the source pinned until the existing grace period expires.
        await scheduleSanityAssetCleanup(req.payload, req, {
          projectId,
          dataset,
          assetId: stagedSource,
          assetKey,
        })
      }
    }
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
    const poster = processing?.poster
    if (poster) {
      const asset = await client.getDocument<SanityImageAsset>(poster.assetId)
      if (
        asset?._type !== 'sanity.imageAsset' ||
        asset._id !== poster.assetId ||
        asset.mimeType !== 'image/jpeg' ||
        poster.sourceAssetId !== receipt.assetId
      )
        throw new Error('The prepared poster no longer matches the video.')
      const posterFolder = resolveSanityMediaFolder('poster', folder, folders)
      if (posterFolder !== false) await assignSanityAssetFolder(client, asset._id, posterFolder)
      const saved = await persistPoster({
        asset,
        collectionSlug,
        documentId,
        req,
        sourceAssetId: poster.sourceAssetId,
        timestamp: poster.timestamp,
        onCreate: operation === 'create',
      })
      return {
        ...doc,
        ...patch,
        updatedAt: saved.updatedAt ?? updatedAt,
        poster: { sanity: { asset }, timestamp: poster.timestamp },
      }
    }
    return { ...doc, ...patch, updatedAt }
  }
}
