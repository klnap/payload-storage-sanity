import type { Endpoint, PayloadRequest } from 'payload'
import { validateMimeType } from 'payload/shared'
import type { SanityMediaDocument } from '@/assets/document'
import { SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type { NativeResult } from '@/core/processing/nativeContract'
import { NATIVE_VIDEO_BYTES } from '@/core/processing/nativeLimits'
import { lockSanityAssetHash, sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'
import {
  authorizeUploadRequest,
  claimData,
  isUploadTicketRequest,
  type UploadTicketRequest,
} from '@/payload/upload-transport/endpoints'
import {
  lockProcessing,
  NATIVE_AUDIENCE,
  NATIVE_PROOF_TTL,
  nativeSigningTransport,
} from '@/payload/upload-transport/nativeEvidence'
import { getSanityAssetId, type SanityAsset } from '@/sanity/assets'
import type { SanityUploadTicketClaims } from '@/transports/protocol'
import { assertReusable } from './nativeProcessing/assets'
import { fail, failureResponse } from './nativeProcessing/errors'
import { finishProcessing } from './nativeProcessing/finish'
import { progressStream } from './nativeProcessing/ndjson'
import { admitOperation, parseOperation } from './nativeProcessing/operation'
import { collectionSlug, getClaim, readCurrent, transaction } from './nativeProcessing/persistence'
import { originAllowed, subjectOf, uuid } from './nativeProcessing/request'
import { admitSource, readStoredSource, sourceKey } from './nativeProcessing/source'
import type {
  NativeProcessingOptions,
  Preparation,
  ProgressHandler,
} from './nativeProcessing/types'

export function createNativeProcessingEndpoints(options: NativeProcessingOptions): Endpoint[] {
  let activeRequests = 0
  const active = new Map<string, { subject: string; abort: AbortController }>()
  const client = options.client.withConfig({ useCdn: false, maxRetries: 0, timeout: 10_000 })
  async function processMedia(
    req: PayloadRequest,
    disconnected: AbortSignal,
    onProgress?: ProgressHandler
  ) {
    let operationId: string | undefined
    let execution: AbortController | undefined
    if (!req.user || !originAllowed(req)) return fail(403, K.apiForbidden)
    const header = req.headers.get('x-sanity-processing')
    if (!header || header.length > 24 * 1024) return fail(400, K.videoProcessingInput)
    if (activeRequests >= 2) return fail(429, K.nativeProcessingBusy)
    activeRequests++
    try {
      const { target, operation, nonce, external, sourceAssetId } = JSON.parse(
        decodeURIComponent(header)
      ) as {
        target: UploadTicketRequest
        operation: unknown
        nonce: string
        external?: unknown
        sourceAssetId?: string
      }
      const plan = parseOperation(operation)
      if (!plan || !uuid.test(nonce) || !isUploadTicketRequest(target) || target.role === 'poster')
        return fail(400, K.videoProcessingInput)
      const admitted = admitOperation(req, options, target, plan)
      if (!admitted) return fail(400, K.videoProcessingInput)
      const { media, upload } = admitted
      const limit = Math.min(options.limit(target.collection, target.mimeType, target.filename))
      if (target.size > limit) return fail(413, K.videoProcessingSize)
      if (!(await authorizeUploadRequest(req, target))) return fail(403, K.apiForbidden)

      const subject = subjectOf(req.user)
      if (active.has(nonce)) return fail(409, K.uploadVideoCropBusy)
      execution = new AbortController()
      operationId = nonce
      active.set(nonce, { subject, abort: execution })
      const signal = AbortSignal.any([
        req.signal ?? disconnected,
        disconnected,
        execution.signal,
        AbortSignal.timeout(105_000),
      ])
      const current =
        target.operation === 'update' && target.documentId != null
          ? await readCurrent(req, target.collection, target.documentId)
          : undefined
      if (target.operation === 'update' && !current) return fail(403, K.apiForbidden)
      const guard = current && {
        updatedAt: current.updatedAt,
        assetId: getSanityAssetId(current as SanityMediaDocument),
      }
      const admittedSource = await admitSource({
        req,
        options,
        target,
        subject,
        guard,
        signal,
        external,
        sourceAssetId,
      })
      if (admittedSource instanceof Response) return admittedSource
      const { storedId, originalTransferNonce } = admittedSource

      const issuedAt = Date.now()
      const signing = nativeSigningTransport(req)
      const base: SanityUploadTicketClaims = {
        audience: NATIVE_AUDIENCE,
        claimEndpoint: NATIVE_AUDIENCE,
        collection: target.collection,
        dataset: options.dataset,
        documentId: target.documentId,
        expiresAt: issuedAt + NATIVE_PROOF_TTL,
        filename: target.filename,
        issuedAt,
        maxSize: limit,
        mimeType: target.mimeType,
        nonce,
        operation: target.operation,
        projectId: options.projectId,
        role: 'asset',
        size: target.size,
        subject,
        version: 2,
      }
      await transaction(req, async (scoped) => {
        if (storedId) {
          const hash = sanityAssetHashFromId(storedId)
          if (!hash || !(await lockSanityAssetHash(scoped, hash)))
            throw new MediaError(sourceKey(storedId))
          await assertReusable(scoped, options, storedId)
        }
        await scoped.payload.create({
          collection: collectionSlug,
          req: scoped,
          overrideAccess: true,
          data: {
            ...claimData(base),
            kind: 'processing',
            assetId: storedId,
            result: { guard, plan },
          },
        })
      })

      let source = req.body as ReadableStream<Uint8Array> | null
      let storedAsset: SanityAsset | undefined
      if (storedId) {
        const stored = await readStoredSource(
          { req, options, client, target, media, signal },
          storedId,
          originalTransferNonce !== undefined
        )
        if (stored instanceof Response) return stored
        source = stored.source
        storedAsset = stored.asset
      }
      if (!source)
        return fail(400, media === 'image' ? K.imageSourceUnavailable : K.videoProcessingInput)

      const outputMime =
        plan.kind === 'poster' ? 'image/jpeg' : media === 'image' ? target.mimeType : 'video/mp4'
      const filename =
        media === 'video' && plan.kind !== 'poster'
          ? `${target.filename.replace(/\.[^.]*$/, '')}.mp4`
          : target.filename
      const acceptOutput = validateMimeType(outputMime, upload.mimeTypes ?? [])
      const required =
        plan.kind !== 'optimize' ||
        (media === 'video' && options.videoOptimization && options.videoOptimization.removeAudio)
      if (!acceptOutput && plan.kind !== 'poster' && required)
        return fail(400, K.videoCropUnsupportedConversion)
      const maxOutputBytes =
        plan.kind === 'poster'
          ? 384 * 1024
          : Math.min(NATIVE_VIDEO_BYTES, options.limit(target.collection, outputMime, filename))

      const job: Preparation = {
        req,
        options,
        client,
        target,
        media,
        nonce,
        subject,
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
      }
      const finish = (result: NativeResult) => finishProcessing(job, result)
      try {
        if (!acceptOutput && plan.kind !== 'poster') return await finish(null)
        const input = {
          source,
          size: target.size,
          mimeType: target.mimeType,
          operation: plan,
          maxOutputBytes,
          signal,
          // Sanity's CDN may re-serve an image with different bytes than the stored original, so
          // its size and SHA-1 cannot be compared; the asset identity and size cap still apply.
          ...(media === 'image' && storedAsset && originalTransferNonce === undefined
            ? { deliveredSource: true }
            : { sourceHash: storedAsset?.sha1hash }),
          onProgress: onProgress && ((progress: number) => onProgress(progress, 'processing')),
        }
        return media === 'image'
          ? await options.native.image!.run(input, options.imageOptimization, finish)
          : await options.native.video!.run(input, options.videoOptimization, finish)
      } finally {
        if (!source.locked) await source.cancel().catch(() => undefined)
      }
    } catch (error) {
      return failureResponse(
        req,
        error,
        Boolean(req.signal?.aborted || disconnected.aborted || execution?.signal.aborted)
      )
    } finally {
      if (operationId && active.get(operationId)?.abort === execution) active.delete(operationId)
      activeRequests--
    }
  }

  return [
    {
      path: SANITY_STORAGE_PATHS.processing,
      method: 'post',
      handler(req) {
        const connection = new AbortController()
        if (req.headers.get('accept') !== 'application/x-ndjson')
          return processMedia(req, connection.signal)
        return progressStream(connection, (onProgress) =>
          processMedia(req, connection.signal, onProgress)
        )
      },
    },
    {
      path: `${SANITY_STORAGE_PATHS.processing}/:id`,
      method: 'delete',
      async handler(req) {
        const nonce = req.routeParams?.id
        if (!req.user || typeof nonce !== 'string' || !uuid.test(nonce) || !originAllowed(req))
          return fail(403, K.apiForbidden)
        const subject = subjectOf(req.user)
        const inProcess = active.get(nonce)
        if (inProcess?.subject === subject) inProcess.abort.abort()
        await transaction(req, async (scoped) => {
          if (!(await lockProcessing(scoped, nonce)))
            throw new Error('Processing needs PostgreSQL.')
          const record = await getClaim(scoped, nonce)
          if (record?.audience !== NATIVE_AUDIENCE || record.subject !== subject) return
          await scoped.payload.update({
            collection: collectionSlug,
            id: nonce,
            req: scoped,
            overrideAccess: true,
            data: { expiresAt: Date.now() },
          })
        })
        return new Response(null, { status: 204 })
      },
    },
  ]
}
