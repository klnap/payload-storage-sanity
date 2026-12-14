import type { SanityClient } from '@sanity/client'
import type { PayloadRequest } from 'payload'
import { hasPosterSignature, isOutsideVideoDuration } from '@/assets/poster'
import { classifyMedia } from '@/core/config'
import { lockSanityAssetHash, sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'
import { lockMediaRow } from '@/payload/lifecycle/asset-lock/assetRowLock'
import {
  authorizeUploadRequest,
  SANITY_POSTER_MAX_SIZE_BYTES,
} from '@/payload/upload-transport/endpoints'
import { readSanityAssetSignature } from '@/payload/upload-transport/readAssetSignature'
import {
  SANITY_UPLOAD_FINALIZATION_SUFFIX,
  SANITY_UPLOAD_SESSION_COLLECTION,
} from '@/payload/upload-transport/sessionCollection'
import { getSanityAssetId, type SanityImageAsset } from '@/sanity/assets'
import { fetchSanityAsset } from '@/sanity/client'
import { verifyFinalizableSanityUploadContext } from '@/transports/protocol'
import type { PosterOptions } from './options'
import { persistPoster, readVideoDocument } from './persistPoster'
import { assignPosterFolder } from './uploadPosterImage'

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status })
}

type PosterClaims = Awaited<ReturnType<typeof verifyFinalizableSanityUploadContext>>['ticket'] & {
  role: 'poster'
  posterTimestamp: number
  sourceAssetId: string
}

function posterTargetMatches(
  value: Record<string, unknown>,
  claims: PosterClaims,
  kind: 'claim' | 'finalization' = 'claim'
): boolean {
  return (
    value.kind === kind &&
    value.nonce === claims.nonce &&
    value.subject === claims.subject &&
    value.collection === claims.collection &&
    value.operation === claims.operation &&
    String(value.documentId) === String(claims.documentId) &&
    value.role === claims.role &&
    value.posterTimestamp === claims.posterTimestamp &&
    value.sourceAssetId === claims.sourceAssetId &&
    value.projectId === claims.projectId &&
    value.dataset === claims.dataset &&
    value.size === claims.size &&
    value.maxSize === claims.maxSize
  )
}

function posterFinalizationMatches(
  value: Record<string, unknown>,
  claims: PosterClaims,
  assetId: string
): boolean {
  return (
    value.kind === 'finalization' &&
    posterTargetMatches(value, claims, 'finalization') &&
    value.assetId === assetId
  )
}

async function validateImageAsset(
  client: SanityClient,
  assetId: string,
  expectedSize: number,
  cdnBaseUrl: string | undefined,
  maxSizeBytes: number,
  expectedMimeType?: string
): Promise<SanityImageAsset> {
  const asset = await fetchSanityAsset(client, assetId)
  if (
    asset?._type !== 'sanity.imageAsset' ||
    asset._id !== assetId ||
    asset.size !== expectedSize ||
    asset.size > maxSizeBytes
  ) {
    throw new Error('Sanity poster asset does not match its upload.')
  }
  const signature = await readSanityAssetSignature(client, asset, cdnBaseUrl)
  const classification = classifyMedia({
    mimeType: expectedMimeType ?? asset.mimeType,
    filename: asset.originalFilename ?? 'poster',
    signature,
  })
  if (
    classification.mediaType !== 'image' ||
    classification.mimeType !== asset.mimeType ||
    !hasPosterSignature(classification.mimeType, signature)
  ) {
    throw new Error('Sanity poster asset is not a valid image.')
  }
  return asset
}

export async function finalizeExternalPoster(
  req: PayloadRequest,
  options: PosterOptions,
  documentId: string | number,
  value: unknown
): Promise<Response> {
  const transport = options.transport
  if (transport?.protocolVersion !== 2) {
    return jsonError('Poster uploads require transport protocol version 2.', 400)
  }
  let verified: Awaited<ReturnType<typeof verifyFinalizableSanityUploadContext>>
  try {
    verified = await verifyFinalizableSanityUploadContext(value, transport.secret, {
      audience: transport.endpoint,
      maxSizeBytes: transport.maxSizeBytes,
    })
  } catch {
    return jsonError('Invalid poster upload receipt.', 401)
  }
  const { receipt, ticket } = verified
  if (
    ticket.role !== 'poster' ||
    ticket.version !== 2 ||
    ticket.collection !== options.collectionSlug ||
    String(ticket.documentId) !== String(documentId) ||
    ticket.projectId !== options.projectId ||
    ticket.dataset !== options.dataset ||
    `${req.user?.collection ?? ''}:${String(req.user?.id)}` !== ticket.subject ||
    ticket.size > Math.min(options.maxSizeBytes, SANITY_POSTER_MAX_SIZE_BYTES)
  ) {
    return jsonError('Poster upload ticket does not authorize this video.', 403)
  }
  const posterTicket = ticket as PosterClaims
  const request = {
    collection: options.collectionSlug,
    documentId,
    filename: ticket.filename,
    mimeType: ticket.mimeType,
    operation: 'update' as const,
    posterTimestamp: posterTicket.posterTimestamp,
    role: 'poster' as const,
    sourceAssetId: posterTicket.sourceAssetId,
    size: ticket.size,
  }
  if (!(await authorizeUploadRequest(req, request))) {
    return jsonError('Not authorized to update this video poster.', 403)
  }
  const document = await readVideoDocument(req, options.collectionSlug, documentId)
  if (
    !document ||
    getSanityAssetId(document) !== posterTicket.sourceAssetId ||
    isOutsideVideoDuration(document, posterTicket.posterTimestamp)
  ) {
    return jsonError('Video changed or poster timestamp is outside its duration.', 409)
  }

  const claim = await req.payload
    .findByID({
      collection: SANITY_UPLOAD_SESSION_COLLECTION as never,
      depth: 0,
      id: ticket.nonce,
      overrideAccess: true,
      req,
    })
    .catch(() => null)
  if (!claim || !posterTargetMatches(claim as Record<string, unknown>, posterTicket)) {
    return jsonError('Poster transfer has no matching durable claim.', 409)
  }
  const finalizationId = `${ticket.nonce}${SANITY_UPLOAD_FINALIZATION_SUFFIX}`
  const priorFinalization = await req.payload
    .findByID({
      collection: SANITY_UPLOAD_SESSION_COLLECTION as never,
      depth: 0,
      id: finalizationId,
      overrideAccess: true,
      req,
    })
    .catch(() => null)
  if (priorFinalization) {
    if (
      !posterFinalizationMatches(
        priorFinalization as Record<string, unknown>,
        posterTicket,
        receipt.assetId
      )
    ) {
      return jsonError('Poster ticket was finalized for another target.', 409)
    }
    return Response.json({ status: 'finalized', assetId: receipt.assetId })
  }

  const asset = await validateImageAsset(
    options.client,
    receipt.assetId,
    receipt.size,
    options.cdnBaseUrl,
    Math.min(options.maxSizeBytes, SANITY_POSTER_MAX_SIZE_BYTES),
    ticket.mimeType
  )
  if (asset.mimeType !== ticket.mimeType) {
    return jsonError('Poster MIME type does not match its signed ticket.', 400)
  }
  await assignPosterFolder(options, asset._id)
  const db = req.payload.db
  const ownsTransaction = req.transactionID == null
  let transactionID: string | number | null = null
  if (ownsTransaction) {
    if (typeof db.beginTransaction !== 'function') {
      return jsonError('Poster finalization requires a Payload transaction.', 503)
    }
    transactionID = await db.beginTransaction()
    if (transactionID == null) {
      return jsonError('Poster finalization requires a Payload transaction.', 503)
    }
    req.transactionID = transactionID
  }

  let savedVersion: Awaited<ReturnType<typeof persistPoster>>
  try {
    if (!(await lockMediaRow(req, documentId))) {
      throw new Error('Poster finalization requires a transaction-scoped media row lock.')
    }
    const hashes = [
      sanityAssetHashFromId(asset._id),
      sanityAssetHashFromId(document.poster?.sanity?.asset?._id ?? ''),
    ]
      .filter((hash): hash is string => hash !== null)
      .sort()
    for (const hash of new Set(hashes)) {
      if (!(await lockSanityAssetHash(req, hash))) {
        throw new Error('Poster finalization requires a transaction-scoped asset lock.')
      }
    }
    const currentAsset = await options.client.getDocument<SanityImageAsset>(asset._id)
    if (!currentAsset || currentAsset._id !== asset._id || currentAsset.size !== asset.size) {
      throw new Error('The poster asset no longer exists in Sanity.')
    }

    // The media update and durable replay result are one Payload commit. If either fails, neither
    // becomes visible; retries can safely reuse the same verified transfer receipt.
    savedVersion = await persistPoster({
      asset,
      collectionSlug: options.collectionSlug,
      documentId,
      req,
      sourceAssetId: posterTicket.sourceAssetId,
      timestamp: posterTicket.posterTimestamp,
    })
    await req.payload.create({
      collection: SANITY_UPLOAD_SESSION_COLLECTION as never,
      data: {
        id: finalizationId,
        kind: 'finalization',
        nonce: ticket.nonce,
        subject: ticket.subject,
        collection: ticket.collection,
        operation: ticket.operation,
        documentId: String(documentId),
        role: posterTicket.role,
        posterTimestamp: posterTicket.posterTimestamp,
        sourceAssetId: posterTicket.sourceAssetId,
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
        result: { poster: { sanity: { asset }, timestamp: posterTicket.posterTimestamp } },
      },
      overrideAccess: true,
      req,
    })
    if (ownsTransaction && transactionID != null) {
      await db.commitTransaction(transactionID)
      delete req.transactionID
    }
  } catch (error) {
    if (ownsTransaction && transactionID != null) {
      await db.rollbackTransaction(transactionID).catch(() => undefined)
      delete req.transactionID
    }

    // A concurrent request may have committed the same receipt while this transaction waited
    // on its unique finalization key. Read only after rolling back the failed transaction.
    const raced = await req.payload
      .findByID({
        collection: SANITY_UPLOAD_SESSION_COLLECTION as never,
        depth: 0,
        id: finalizationId,
        overrideAccess: true,
        req,
      })
      .catch(() => null)
    if (
      raced &&
      posterFinalizationMatches(raced as Record<string, unknown>, posterTicket, asset._id)
    ) {
      return Response.json({ status: 'finalized', assetId: asset._id })
    }
    throw error
  }
  return Response.json({ status: 'finalized', assetId: asset._id, ...savedVersion })
}
