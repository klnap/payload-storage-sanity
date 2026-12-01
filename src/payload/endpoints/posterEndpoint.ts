import { Buffer } from 'node:buffer'
import type { Endpoint, PayloadRequest } from 'payload'
import { hasPosterSignature, isOutsideVideoDuration, posterUploadFilename } from '@/assets/poster'
import { classifyMedia } from '@/core/config'
import { mediaEndpointPath, SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import { finalizeExternalPoster } from '@/payload/posters/finalizeExternalPoster'
import type { PosterOptions } from '@/payload/posters/options'
import { persistPoster, readVideoDocument } from '@/payload/posters/persistPoster'
import { assignPosterFolder, uploadPosterImage } from '@/payload/posters/uploadPosterImage'
import { getSanityAssetId } from '@/sanity/assets'
import { authorizeUploadRequest, SANITY_POSTER_MAX_SIZE_BYTES } from '../upload-transport/endpoints'

const MAX_POSTER_FINALIZATION_BODY_BYTES = 24 * 1024

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status })
}

function readTimestamp(value: string | null): number | null {
  if (value == null || value.trim() === '') return null
  const timestamp = Number(value)
  return Number.isFinite(timestamp) && timestamp >= 0 ? timestamp : null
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

export function createSanityVideoPosterEndpoint(options: PosterOptions): Endpoint {
  return {
    path: mediaEndpointPath(SANITY_STORAGE_PATHS.poster, options.collectionSlug),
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
          return await finalizeExternalPoster(req, options, documentId, context)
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
          isOutsideVideoDuration(document, timestamp)
        ) {
          return jsonError('Video is unavailable or poster timestamp is outside its duration.', 409)
        }
        const asset = await uploadPosterImage(
          options.client,
          Buffer.from(body.bytes),
          classification.mimeType,
          posterUploadFilename(document, classification.mimeType)
        )
        if (!asset) return jsonError('Sanity returned an invalid poster asset.', 502)
        await assignPosterFolder(options, asset._id)
        const savedVersion = await persistPoster({
          asset,
          collectionSlug: options.collectionSlug,
          documentId,
          req,
          sourceAssetId,
          timestamp,
        })
        return Response.json({ status: 'finalized', assetId: asset._id, ...savedVersion })
      } catch {
        return jsonError('Poster operation failed.', 500)
      }
    },
  }
}
