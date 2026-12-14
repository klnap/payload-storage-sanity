import type { PayloadRequest } from 'payload'
import type { SanityMediaDocument } from '@/assets/document'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type { NativeResult } from '@/core/processing/nativeContract'
import type { PreparedPoster, PreparedUpload } from '@/core/processing/preparedUpload'
import { lockSanityAssetHash } from '@/payload/lifecycle/asset-lock'
import { lockMediaRow } from '@/payload/lifecycle/asset-lock/assetRowLock'
import { authorizeUploadRequest, claimData } from '@/payload/upload-transport/endpoints'
import { lockProcessing, NATIVE_PROOF_TTL } from '@/payload/upload-transport/nativeEvidence'
import { getSanityAssetId } from '@/sanity/assets'
import { signSanityUploadReceipt, signSanityUploadTicket } from '@/transports/protocol'
import { bodyHash, stageAsset } from './assets'
import { fail } from './errors'
import { collectionSlug, getClaim, readCurrent, transaction } from './persistence'
import { sourcePath } from './source'
import type { Preparation } from './types'

/** Runs the finish stages with the handler's locks and claim check, all in one transaction. */
function stage(
  job: Preparation,
  hashes: string[],
  write: (scoped: PayloadRequest) => Promise<Response>
) {
  const { req, target, guard, nonce } = job
  return transaction(req, async (scoped) => {
    if (target.documentId != null) {
      if (!(await lockMediaRow(scoped, target.documentId)))
        throw new MediaError(K.uploadVideoCropSourceChanged)
      const latest = await readCurrent(scoped, target.collection, target.documentId)
      if (
        !latest ||
        latest.updatedAt !== guard?.updatedAt ||
        getSanityAssetId(latest as SanityMediaDocument) !== guard?.assetId
      )
        throw new MediaError(K.uploadVideoCropSourceChanged)
    }
    if (!(await lockProcessing(scoped, nonce))) throw new MediaError(K.nativeProcessingFailed)
    const pending = await getClaim(scoped, nonce)
    if (pending?.kind !== 'processing' || pending.expiresAt <= Date.now())
      throw new DOMException('Processing cancelled.', 'AbortError')
    for (const hash of new Set(hashes.sort())) {
      if (!(await lockSanityAssetHash(scoped, hash))) throw new MediaError(K.nativeProcessingFailed)
    }
    return write(scoped)
  })
}

export async function finishProcessing(job: Preparation, result: NativeResult) {
  job.signal.throwIfAborted()
  if (job.plan.kind === 'poster') return finishPoster(job, job.plan.timestamp, result)
  return finishOutput(job, result)
}

async function finishPoster(job: Preparation, timestamp: number, result: NativeResult) {
  const { options, client, target, nonce, storedId, guard, signal } = job
  if (!result?.originalHash || result.mimeType !== 'image/jpeg')
    return fail(422, K.posterPreparationFailed)
  const posterHash = await bodyHash(result.body(), signal)
  return stage(job, [posterHash], async (scoped) => {
    const asset = await stageAsset(
      scoped,
      options,
      client,
      result,
      posterHash,
      'poster.jpg',
      signal
    )
    const preview = sourcePath(asset, options.projectId, options.dataset)
    await scoped.payload.update({
      collection: collectionSlug,
      id: nonce,
      req: scoped,
      overrideAccess: true,
      data: {
        kind: 'claim',
        role: 'poster',
        expiresAt: Date.now() + NATIVE_PROOF_TTL,
        assetId: asset._id,
        processingSourceAssetId: storedId,
        posterTimestamp: timestamp,
        result: { guard, sourceHash: result.originalHash, sourceSize: target.size },
      },
    })
    return Response.json(
      {
        operationId: nonce,
        preview,
        ...(Boolean(job.external) && {
          transfer: {
            filename: target.filename,
            mimeType: target.mimeType,
            size: target.size,
            clientUploadContext: job.external as PreparedUpload['clientUploadContext'],
          },
        }),
      } satisfies PreparedPoster,
      { headers: { 'Cache-Control': 'no-store' } }
    )
  })
}

async function finishOutput(job: Preparation, result: NativeResult) {
  const {
    req,
    options,
    client,
    target,
    nonce,
    plan,
    guard,
    storedId,
    storedAsset,
    external,
    originalTransferNonce,
    base,
    signing,
    filename,
    maxOutputBytes,
    signal,
    onProgress,
  } = job
  // External originals are already staged. Carry them through the ordinary
  // signed finalization path when optional preparation preserves their bytes.
  if (!result && external && storedAsset) {
    return Response.json({
      filename: target.filename,
      mimeType: target.mimeType,
      size: target.size,
      clientUploadContext: external,
    })
  }
  if (!result) return new Response(null, { status: 204 })
  const sha1 = await bodyHash(result.body(), signal)
  const posterHash = result.poster && (await bodyHash(result.poster.body(), signal))
  const metadata = {
    filename,
    mimeType: result.mimeType,
    size: result.size,
  }
  if (!(await authorizeUploadRequest(req, { ...target, ...metadata })))
    return fail(403, K.apiForbidden)
  return stage(job, posterHash ? [sha1, posterHash] : [sha1], async (scoped) => {
    const raw = await stageAsset(
      scoped,
      options,
      client,
      result,
      sha1,
      filename,
      signal,
      onProgress && ((fraction) => onProgress(fraction, 'upload'))
    )
    const stagedPoster = result.poster
    const posterAsset =
      stagedPoster && posterHash
        ? await stageAsset(
            scoped,
            options,
            client,
            { ...stagedPoster, mimeType: 'image/jpeg' },
            posterHash,
            'poster.jpg',
            signal
          )
        : undefined
    const poster = posterAsset &&
      stagedPoster && {
        assetId: posterAsset._id,
        timestamp: stagedPoster.timestamp,
        sourceAssetId: raw._id,
      }
    signal.throwIfAborted()
    const now = Date.now()
    const claims = {
      ...base,
      ...metadata,
      issuedAt: now,
      expiresAt: now + NATIVE_PROOF_TTL,
      maxSize: maxOutputBytes,
    }
    const ticket = await signSanityUploadTicket(claims, signing.secret)
    const receipt = await signSanityUploadReceipt({ ...claims, assetId: raw._id }, signing.secret)
    await scoped.payload.update({
      collection: collectionSlug,
      id: nonce,
      req: scoped,
      overrideAccess: true,
      data: {
        ...claimData(claims),
        kind: 'claim',
        assetId: raw._id,
        processingSourceAssetId: storedId,
        processingPosterAssetId: poster?.assetId,
        result: {
          guard,
          plan,
          poster,
          width: result.width,
          height: result.height,
          externalNonce: originalTransferNonce,
          ...(originalTransferNonce && { sourceCreatedAt: storedAsset?._createdAt }),
        },
      },
    })
    return Response.json({
      ...metadata,
      omittedTimecode: result.omittedTimecode,
      preview: {
        url: sourcePath(raw, options.projectId, options.dataset),
        width: result.width,
        height: result.height,
        posterURL: posterAsset && sourcePath(posterAsset, options.projectId, options.dataset),
      },
      clientUploadContext: {
        sanityProcessing: {
          sanityUpload: { protocolVersion: 2, ticket: ticket.token, receipt: receipt.token },
        },
      },
    } satisfies PreparedUpload)
  })
}
