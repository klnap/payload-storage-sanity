import { Buffer } from 'node:buffer'
import type { SanityClient } from '@sanity/client'
import type { Endpoint, PayloadRequest } from 'payload'
import type { SanityMediaFolderOption, SanityMediaFolders, UploadTransport } from '@/core/config'
import { classifyMedia, resolveSanityMediaFolder } from '@/core/config'
import type { JsonValue } from '@/core/contracts'
import type { SanityMediaDocument } from '@/features/media/document'
import { SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY } from '@/features/media/fields'
import { withTrustedUpstreamWrite } from '@/features/media/internalRequestMarkers'
import { getSanityAssetId, type SanityImageAsset } from '@/sanity/assets'
import { assignSanityAssetFolder } from '@/sanity/folders'
import { mapSanityUploadResult } from '@/features/media/storage-adapter'
import { fetchSanityAsset } from '@/sanity/client'
import { SANITY_POSTER_MAX_SIZE_BYTES, authorizeUploadRequest } from './endpoints'
import {
  SANITY_UPLOAD_FINALIZATION_SUFFIX,
  SANITY_UPLOAD_SESSION_COLLECTION,
} from './sessionCollection'
import { verifySanityClientUploadContext } from './protocol'
import { readSanityAssetSignature } from './finalizeExternalUpload'

export type PosterEndpointOptions = {
  cdnBaseUrl?: string
  client: SanityClient
  collectionSlug: string
  dataset: string
  folder?: SanityMediaFolderOption
  folders?: false | SanityMediaFolders
  maxSizeBytes: number
  projectId: string
  transport?: UploadTransport
}

const MAX_POSTER_FINALIZATION_BODY_BYTES = 24 * 1024

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status })
}

function readTimestamp(value: string | null): number | null {
  if (value == null || value.trim() === '') return null
  const timestamp = Number(value)
  return Number.isFinite(timestamp) && timestamp >= 0 ? timestamp : null
}

function hasPosterSignature(mimeType: string, bytes: Uint8Array): boolean {
  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  }
  if (mimeType === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    )
  }
  if (mimeType === 'image/webp') {
    return (
      bytes.length >= 12 &&
      String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP'
    )
  }
  return false
}

async function readBoundedBytes(
  req: PayloadRequest,
  maxSizeBytes: number
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  const contentType = req.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
  if (!contentType?.startsWith('image/')) return null

  const rawLength = req.headers.get('content-length')
  if (rawLength != null && (!/^\d+$/.test(rawLength) || Number(rawLength) > maxSizeBytes)) {
    throw new RangeError('Poster exceeds the configured size limit.')
  }

  const stream = req.body as ReadableStream<Uint8Array> | null
  if (!stream || typeof stream.getReader !== 'function') return null
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value?.byteLength) continue
      size += value.byteLength
      if (size > maxSizeBytes) {
        await reader.cancel().catch(() => undefined)
        throw new RangeError('Poster exceeds the configured size limit.')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  if (size === 0) return null
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  if (rawLength != null && Number(rawLength) !== size) {
    throw new Error('Poster size does not match Content-Length.')
  }
  return { bytes, mimeType: contentType }
}

async function readPosterFinalizationBody(req: PayloadRequest): Promise<unknown> {
  const rawLength = req.headers.get('content-length')
  if (
    rawLength != null &&
    (!/^\d+$/.test(rawLength) || Number(rawLength) > MAX_POSTER_FINALIZATION_BODY_BYTES)
  ) {
    throw new RangeError('Poster finalization request is too large.')
  }
  const stream = req.body as ReadableStream<Uint8Array> | null
  if (stream && typeof stream.getReader === 'function') {
    const reader = stream.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > MAX_POSTER_FINALIZATION_BODY_BYTES) {
          await reader.cancel().catch(() => undefined)
          throw new RangeError('Poster finalization request is too large.')
        }
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }
    if (size === 0 || (rawLength != null && Number(rawLength) !== size)) {
      throw new Error('Poster finalization request size is invalid.')
    }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    return JSON.parse(new TextDecoder().decode(bytes))
  }
  return undefined
}

type PosterClaims = Awaited<ReturnType<typeof verifySanityClientUploadContext>>['ticket'] & {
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

async function readVideoDocument(
  req: PayloadRequest,
  collectionSlug: string,
  id: number | string
): Promise<SanityMediaDocument | null> {
  try {
    return (await req.payload.findByID({
      collection: collectionSlug as never,
      depth: 0,
      id,
      overrideAccess: true,
      req,
    })) as SanityMediaDocument
  } catch {
    return null
  }
}

async function persistPoster({
  asset,
  collectionSlug,
  documentId,
  req,
  sourceAssetId,
  timestamp,
}: {
  asset: SanityImageAsset
  collectionSlug: string
  documentId: string | number
  req: PayloadRequest
  sourceAssetId: string
  timestamp: number
}): Promise<void> {
  const document = await readVideoDocument(req, collectionSlug, documentId)
  if (
    document?.mediaMetadata?.mediaType !== 'video' ||
    getSanityAssetId(document) !== sourceAssetId ||
    (typeof document.mediaMetadata.duration === 'number' &&
      timestamp > document.mediaMetadata.duration)
  ) {
    throw new Error('Video changed or poster timestamp is outside its duration.')
  }
  const priorContext = req.context
  const previousPosterSourceAssetId = priorContext?.[SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY]
  const previousSkipCloudStorage = priorContext?.skipCloudStorage
  req.context = {
    ...priorContext,
    [SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY]: sourceAssetId,
    skipCloudStorage: true,
  }
  try {
    await withTrustedUpstreamWrite(req, () =>
      req.payload.update({
        collection: collectionSlug as never,
        data: {
          mediaMetadata: {
            ...(document.mediaMetadata ?? {}),
            mediaType: 'video',
            poster: { asset, timestamp },
          },
        },
        depth: 0,
        draft: (document as SanityMediaDocument & { _status?: string })._status === 'draft',
        id: documentId,
        overrideAccess: false,
        req,
      })
    )
  } finally {
    if (!req.context) req.context = {}
    if (previousPosterSourceAssetId === undefined) {
      delete req.context[SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY]
    } else {
      req.context[SANITY_POSTER_SOURCE_ASSET_CONTEXT_KEY] = previousPosterSourceAssetId
    }
    if (previousSkipCloudStorage === undefined) {
      delete req.context.skipCloudStorage
    } else {
      req.context.skipCloudStorage = previousSkipCloudStorage
    }
  }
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
  const signature = await readSanityAssetSignature(asset, cdnBaseUrl)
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

async function persistExternalPoster(
  req: PayloadRequest,
  options: PosterEndpointOptions,
  documentId: string | number,
  value: unknown
): Promise<Response> {
  const transport = options.transport
  if (transport?.protocolVersion !== 2) {
    return jsonError('Poster uploads require transport protocol version 2.', 400)
  }
  let verified: Awaited<ReturnType<typeof verifySanityClientUploadContext>>
  try {
    verified = await verifySanityClientUploadContext(value, transport.secret, {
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
    (typeof document.mediaMetadata?.duration === 'number' &&
      posterTicket.posterTimestamp > document.mediaMetadata.duration)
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
  const folderPath = resolveSanityMediaFolder('poster', options.folder, options.folders)
  if (folderPath !== false) await assignSanityAssetFolder(options.client, asset._id, folderPath)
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

  try {
    // The media update and durable replay result are one Payload commit. If either fails, neither
    // becomes visible; retries can safely reuse the same verified transfer receipt.
    await persistPoster({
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
        result: { mediaMetadata: { poster: { asset, timestamp: posterTicket.posterTimestamp } } },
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
  return Response.json({ status: 'finalized', assetId: asset._id })
}

export function createSanityVideoPosterEndpoint(options: PosterEndpointOptions): Endpoint {
  return {
    path: '/:id/poster',
    method: 'post',
    handler: async (req) => {
      try {
        const rawId = req.routeParams?.id
        if (typeof rawId !== 'string' || rawId.length === 0) {
          return jsonError('A video document ID is required.', 400)
        }
        if (!req.user) return jsonError('Not authorized to update this video poster.', 403)
        const documentId = rawId
        const contentType = req.headers.get('content-type')?.toLowerCase() ?? ''
        if (contentType.startsWith('application/json')) {
          let context: unknown
          try {
            context = await readPosterFinalizationBody(req)
          } catch (error) {
            if (error instanceof RangeError) {
              return jsonError(error.message, 413)
            }
            return jsonError('Invalid poster finalization request.', 400)
          }
          return await persistExternalPoster(req, options, documentId, context)
        }

        if (options.transport) {
          return jsonError('Use the configured upload transport for poster bytes.', 400)
        }
        const timestamp = readTimestamp(req.headers.get('x-sanity-poster-timestamp'))
        if (timestamp == null) return jsonError('A valid poster timestamp is required.', 400)
        const sourceAssetId = req.headers.get('x-sanity-video-asset-id')
        if (!sourceAssetId?.startsWith('file-')) {
          return jsonError('A valid source video asset ID is required.', 400)
        }
        const maxSizeBytes = Math.min(options.maxSizeBytes, SANITY_POSTER_MAX_SIZE_BYTES)
        let body: Awaited<ReturnType<typeof readBoundedBytes>>
        try {
          body = await readBoundedBytes(req, maxSizeBytes)
        } catch (error) {
          return jsonError(
            error instanceof RangeError ? error.message : 'Poster upload failed.',
            error instanceof RangeError ? 413 : 400
          )
        }
        if (!body) return jsonError('Poster image bytes are required.', 400)
        const classification = classifyMedia({
          mimeType: body.mimeType,
          filename: `poster.${body.mimeType.split('/')[1] ?? 'img'}`,
          signature: body.bytes.subarray(0, 32),
        })
        if (
          classification.mediaType !== 'image' ||
          classification.mimeType !== body.mimeType ||
          !hasPosterSignature(classification.mimeType, body.bytes)
        ) {
          return jsonError('Poster bytes do not match a supported image type.', 415)
        }
        const authorized = await authorizeUploadRequest(req, {
          collection: options.collectionSlug,
          documentId,
          filename: 'poster',
          mimeType: body.mimeType,
          operation: 'update',
          posterTimestamp: timestamp,
          role: 'poster',
          sourceAssetId,
          size: body.bytes.byteLength,
        })
        if (!authorized) return jsonError('Not authorized to update this video poster.', 403)
        const document = await readVideoDocument(req, options.collectionSlug, documentId)
        if (!document) return jsonError('Video document was not found.', 404)
        if (
          getSanityAssetId(document) !== sourceAssetId ||
          (typeof document.mediaMetadata?.duration === 'number' &&
            timestamp > document.mediaMetadata.duration)
        ) {
          return jsonError('Video is unavailable or poster timestamp is outside its duration.', 409)
        }
        const raw = await options.client.assets.upload('image', Buffer.from(body.bytes), {
          contentType: classification.mimeType,
          filename: `poster.${classification.mimeType.split('/')[1] ?? 'img'}`,
        })
        const asset = mapSanityUploadResult(raw as JsonValue)
        if (
          asset._type !== 'sanity.imageAsset' ||
          asset.size !== body.bytes.byteLength ||
          asset.mimeType !== classification.mimeType
        ) {
          return jsonError('Sanity returned an invalid poster asset.', 502)
        }
        const folderPath = resolveSanityMediaFolder('poster', options.folder, options.folders)
        if (folderPath !== false)
          await assignSanityAssetFolder(options.client, asset._id, folderPath)
        await persistPoster({
          asset,
          collectionSlug: options.collectionSlug,
          documentId,
          req,
          sourceAssetId,
          timestamp,
        })
        return Response.json({ status: 'finalized', assetId: asset._id })
      } catch {
        return jsonError('Poster operation failed.', 500)
      }
    },
  }
}
