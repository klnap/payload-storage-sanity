import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import type { SanityClient } from '@sanity/client'
import type { Endpoint, PayloadRequest } from 'payload'
import { uploadRequiresServerValidation, validateMimeType } from 'payload/shared'
import type { SanityMediaDocument } from '@/assets/document'
import { classifyMedia, type UploadTransport } from '@/core/config'
import type {
  ResolvedImageOptimization,
  ResolvedVideoOptimization,
} from '@/core/config/assetOptimization'
import { SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import { SANITY_STORAGE_I18N_KEYS as K, type SanityStorageI18nKey } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type {
  Crop,
  NativeOperation,
  NativeProcessing,
  NativeResult,
} from '@/core/processing/nativeContract'
import { NATIVE_VIDEO_BYTES, nativeMediaLimit } from '@/core/processing/nativeLimits'
import type { PreparedPoster, PreparedUpload } from '@/core/processing/preparedUpload'
import { lockSanityAssetHash, sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'
import { lockMediaRow } from '@/payload/lifecycle/asset-lock/assetRowLock'
import { createSanityAssetKey } from '@/payload/lifecycle/assetCleanup/identity'
import { guardSanityAssetAssociation } from '@/payload/lifecycle/assetCleanup/runner'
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
import {
  SANITY_UPLOAD_FINALIZATION_SUFFIX,
  SANITY_UPLOAD_SESSION_COLLECTION,
} from '@/payload/upload-transport/sessionCollection'
import { getSanityAssetId, type SanityAsset } from '@/sanity/assets'
import { SANITY_IMAGE_METADATA_EXTRACT } from '@/sanity/client'
import {
  type SanityUploadTicketClaims,
  signSanityUploadReceipt,
  signSanityUploadTicket,
  verifyFinalizableSanityUploadContext,
} from '@/transports/protocol'

type Options = {
  client: SanityClient
  cleanupEnabled: boolean
  projectId: string
  dataset: string
  native: Partial<NativeProcessing>
  imageOptimization: ResolvedImageOptimization
  videoOptimization: ResolvedVideoOptimization
  transport?: UploadTransport
  limit: (collection: string, mime: string, filename: string) => number
}
const collectionSlug = SANITY_UPLOAD_SESSION_COLLECTION as never
const fail = (status: number, key: SanityStorageI18nKey) => Response.json({ key }, { status })
/** Mirrors Payload's cookie CSRF rule; with no allowlist configured, only the server origin is accepted. */
function originAllowed(req: PayloadRequest) {
  const origin = req.headers.get('origin')
  if (!origin) return true
  const { csrf, serverURL } = req.payload.config
  return csrf.length
    ? csrf.includes(origin)
    : origin === URL.parse(serverURL || req.url || '')?.origin
}

// Source and asset-identity failures name the media that was being read.
const sourceKey = (assetId?: string) =>
  assetId?.startsWith('image-') ? K.imageSourceUnavailable : K.videoProcessingInput

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const assetIdPattern =
  /^(?:image-[a-f0-9]{40}-[1-9][0-9]{0,5}x[1-9][0-9]{0,5}|file-[a-f0-9]{40})-[a-z0-9]{1,12}$/
const tenantPattern = /^[a-z0-9_-]+$/i

async function requestBodyIsEmpty(
  body: ReadableStream<Uint8Array> | null | undefined,
  signal: AbortSignal
): Promise<boolean> {
  signal.throwIfAborted()
  if (!body) return true

  // Next.js can expose an empty stream for a POST without a body.
  const reader = body.getReader()
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    for (;;) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) return true
      if (value.byteLength) {
        cancel()
        return false
      }
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

function parseOperation(input: unknown): NativeOperation | undefined {
  if (!input || typeof input !== 'object' || !('kind' in input)) return
  if (input.kind === 'optimize') {
    const timestamp = 'posterTimestamp' in input ? input.posterTimestamp : undefined
    if (
      timestamp !== undefined &&
      (typeof timestamp !== 'number' ||
        !Number.isFinite(timestamp) ||
        timestamp < 0 ||
        timestamp > 120)
    )
      return
    return {
      kind: 'optimize',
      posterTimestamp: timestamp,
      posterRequired:
        timestamp !== undefined && 'posterRequired' in input && input.posterRequired === true,
    }
  }
  if (
    input.kind === 'poster' &&
    'timestamp' in input &&
    typeof input.timestamp === 'number' &&
    Number.isFinite(input.timestamp) &&
    input.timestamp >= 0 &&
    input.timestamp <= 120
  )
    return { kind: 'poster', timestamp: input.timestamp }
  if (input.kind !== 'crop' || !('rect' in input) || !input.rect || typeof input.rect !== 'object')
    return
  const rect = input.rect as Crop
  if (
    ['left', 'top', 'width', 'height'].every((key) => {
      const value = rect[key as keyof Crop]
      return Number.isSafeInteger(value) && value >= 0 && value <= 32768
    }) &&
    rect.width &&
    rect.height
  ) {
    const timestamp = 'posterTimestamp' in input ? input.posterTimestamp : undefined
    if (
      timestamp !== undefined &&
      (typeof timestamp !== 'number' ||
        !Number.isFinite(timestamp) ||
        timestamp < 0 ||
        timestamp > 120)
    )
      return
    return {
      kind: 'crop',
      rect,
      posterTimestamp: timestamp,
      posterRequired: 'posterRequired' in input && input.posterRequired === true,
    }
  }
}

async function transaction<T>(req: PayloadRequest, run: (scoped: PayloadRequest) => Promise<T>) {
  const { db } = req.payload
  if (req.transactionID != null) throw new Error('Processing endpoint already has a transaction.')
  const id = await db.beginTransaction()
  if (id == null) throw new Error('Processing requires PostgreSQL transactions.')
  // Payload requests inherit web Request accessors. Scope only the transaction ID.
  req.transactionID = id
  try {
    const value = await run(req)
    await db.commitTransaction(id)
    return value
  } catch (error) {
    await db.rollbackTransaction(id)
    throw error
  } finally {
    delete req.transactionID
  }
}

function sourcePath(asset: SanityAsset, projectId: string, dataset: string) {
  if (
    !tenantPattern.test(projectId) ||
    !tenantPattern.test(dataset) ||
    !assetIdPattern.test(asset._id)
  )
    throw new MediaError(sourceKey(asset._id))
  const kind = asset._id.startsWith('image-') ? 'image' : 'file'
  const extensionIndex = asset._id.lastIndexOf('-')
  const path = `${kind}s/${projectId}/${dataset}/${asset._id.slice(kind.length + 1, extensionIndex)}.${asset._id.slice(extensionIndex + 1)}`
  if (
    path !== asset.path ||
    asset._type !== `sanity.${kind}Asset` ||
    asset.sha1hash !== sanityAssetHashFromId(asset._id)
  )
    throw new MediaError(sourceKey(asset._id))
  return `https://cdn.sanity.io/${path}`
}

async function getClaim(req: PayloadRequest, id: string) {
  return req.payload.findByID({
    collection: collectionSlug,
    id,
    overrideAccess: true,
    disableErrors: true,
    depth: 0,
    req,
  })
}

export function createNativeProcessingEndpoints(options: Options): Endpoint[] {
  let activeRequests = 0
  const active = new Map<string, { subject: string; abort: AbortController }>()
  const client = options.client.withConfig({ useCdn: false, maxRetries: 0, timeout: 10_000 })
  async function processMedia(
    req: PayloadRequest,
    disconnected: AbortSignal,
    onProgress?: (progress: number, phase: 'processing' | 'upload') => void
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
      const config = req.payload.collections[target.collection]?.config
      const media = classifyMedia({
        mimeType: target.mimeType,
        filename: target.filename,
      }).mediaType
      if (
        config?.upload?.adapter !== 'sanity' ||
        (media !== 'video' && media !== 'image') ||
        !options.native[media] ||
        !nativeMediaLimit(target.mimeType) ||
        uploadRequiresServerValidation({
          allowRestrictedFileTypes: config.upload.allowRestrictedFileTypes,
          filename: target.filename,
          mimeType: target.mimeType,
        }) ||
        (plan.kind === 'crop' && config.upload.crop === false) ||
        (plan.kind === 'poster' && media !== 'video') ||
        (plan.kind === 'optimize' &&
          plan.posterRequired &&
          (media !== 'video' || !(options.videoOptimization || undefined)?.removeAudio)) ||
        !validateMimeType(target.mimeType, config.upload.mimeTypes ?? [])
      )
        return fail(400, K.videoProcessingInput)
      const limit = Math.min(options.limit(target.collection, target.mimeType, target.filename))
      if (target.size > limit) return fail(413, K.videoProcessingSize)
      if (!(await authorizeUploadRequest(req, target))) return fail(403, K.apiForbidden)

      const subject = `${req.user.collection ?? ''}:${String(req.user.id)}`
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
      let storedId: string | undefined
      let originalTransferNonce: string | undefined
      if (external !== undefined) {
        const transport = options.transport
        if (!transport || sourceAssetId || !(await requestBodyIsEmpty(req.body, signal)))
          return fail(400, K.videoProcessingInput)
        const { ticket, receipt } = await verifyFinalizableSanityUploadContext(
          external,
          transport.secret,
          {
            audience: transport.endpoint,
            maxSizeBytes: transport.maxSizeBytes,
          }
        )
        const claim = await getClaim(req, ticket.nonce)
        if (
          ticket.role === 'poster' ||
          ticket.subject !== subject ||
          ticket.projectId !== options.projectId ||
          ticket.dataset !== options.dataset ||
          ticket.collection !== target.collection ||
          ticket.operation !== target.operation ||
          String(ticket.documentId) !== String(target.documentId) ||
          ticket.size !== target.size ||
          ticket.mimeType !== target.mimeType ||
          ticket.filename !== target.filename ||
          !claim ||
          claim.kind !== 'claim' ||
          claim.subject !== subject ||
          claim.projectId !== options.projectId ||
          claim.dataset !== options.dataset ||
          claim.collection !== target.collection ||
          claim.audience !== ticket.audience ||
          claim.size !== ticket.size ||
          claim.maxSize !== ticket.maxSize ||
          claim.operation !== ticket.operation ||
          (await getClaim(req, ticket.nonce + SANITY_UPLOAD_FINALIZATION_SUFFIX))
        )
          return fail(403, K.apiForbidden)
        storedId = receipt.assetId
        originalTransferNonce = ticket.nonce
      } else if (sourceAssetId !== undefined) {
        if (
          !guard?.assetId ||
          guard.assetId !== sourceAssetId ||
          !(await requestBodyIsEmpty(req.body, signal))
        )
          return fail(409, K.uploadVideoCropSourceChanged)
        storedId = sourceAssetId
      } else if (!req.body || options.transport) {
        return fail(400, K.videoProcessingInput)
      }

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
        const asset = await client.getDocument<SanityAsset>(storedId, { signal })
        if (
          !asset ||
          asset._id !== storedId ||
          asset.size !== target.size ||
          asset.mimeType !== target.mimeType
        )
          return fail(409, K.uploadVideoCropSourceChanged)
        // Only video editing reads byte ranges; an image source is one bounded complete response.
        const sourceFailure =
          media === 'image' ? K.imageSourceUnavailable : K.videoSourceRangeFailed
        const upstream = await fetch(sourcePath(asset, options.projectId, options.dataset), {
          cache: 'no-store',
          redirect: 'error',
          signal,
        }).catch(() => {
          throw new MediaError(sourceFailure)
        })
        if (
          !upstream.ok ||
          !upstream.body ||
          Number(upstream.headers.get('content-length')) > target.size
        ) {
          req.payload.logger.warn({ status: upstream.status, media }, 'Native source read failed')
          await upstream.body?.cancel()
          return fail(502, sourceFailure)
        }
        source = upstream.body
        storedAsset = asset
      }
      if (!source)
        return fail(400, media === 'image' ? K.imageSourceUnavailable : K.videoProcessingInput)

      const outputMime =
        plan.kind === 'poster' ? 'image/jpeg' : media === 'image' ? target.mimeType : 'video/mp4'
      const filename =
        media === 'video' && plan.kind !== 'poster'
          ? `${target.filename.replace(/\.[^.]*$/, '')}.mp4`
          : target.filename
      const acceptOutput = validateMimeType(outputMime, config.upload.mimeTypes ?? [])
      const required =
        plan.kind !== 'optimize' ||
        (media === 'video' && options.videoOptimization && options.videoOptimization.removeAudio)
      if (!acceptOutput && plan.kind !== 'poster' && required)
        return fail(400, K.videoCropUnsupportedConversion)
      const maxOutputBytes =
        plan.kind === 'poster'
          ? 384 * 1024
          : Math.min(NATIVE_VIDEO_BYTES, options.limit(target.collection, outputMime, filename))

      async function stage(hashes: string[], write: (scoped: PayloadRequest) => Promise<Response>) {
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
            if (!(await lockSanityAssetHash(scoped, hash)))
              throw new MediaError(K.nativeProcessingFailed)
          }
          return write(scoped)
        })
      }

      async function finish(result: NativeResult) {
        signal.throwIfAborted()
        if (plan?.kind === 'poster') {
          if (!result?.originalHash || result.mimeType !== 'image/jpeg')
            return fail(422, K.posterPreparationFailed)
          const posterHash = await bodyHash(result.body(), signal)
          return stage([posterHash], async (scoped) => {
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
                posterTimestamp: plan.timestamp,
                result: { guard, sourceHash: result.originalHash, sourceSize: target.size },
              },
            })
            return Response.json(
              {
                operationId: nonce,
                preview,
                ...(Boolean(external) && {
                  transfer: {
                    filename: target.filename,
                    mimeType: target.mimeType,
                    size: target.size,
                    clientUploadContext: external as PreparedUpload['clientUploadContext'],
                  },
                }),
              } satisfies PreparedPoster,
              { headers: { 'Cache-Control': 'no-store' } }
            )
          })
        }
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
        return stage(posterHash ? [sha1, posterHash] : [sha1], async (scoped) => {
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
          const receipt = await signSanityUploadReceipt(
            { ...claims, assetId: raw._id },
            signing.secret
          )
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
          ...(media === 'image' && storedAsset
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
      if (
        req.signal?.aborted ||
        disconnected.aborted ||
        execution?.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      )
        return new Response(null, { status: 499 })
      if (error instanceof MediaError)
        return fail(error.key === K.uploadVideoCropSourceChanged ? 409 : 422, error.key)
      req.payload.logger.warn(
        { name: error instanceof Error ? error.name : 'Unknown' },
        'Native media preparation failed'
      )
      return fail(422, K.nativeProcessingFailed)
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
        const encoder = new TextEncoder()
        return new Response(
          new ReadableStream({
            async start(output) {
              const send = (event: object) => {
                if (!connection.signal.aborted)
                  output.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
              }
              const last = { processing: 0, upload: 0 }
              try {
                const response = await processMedia(req, connection.signal, (progress, phase) => {
                  const percent = Math.floor(progress * 100)
                  if (percent > last[phase]) {
                    last[phase] = percent
                    send({ progress, phase })
                  }
                })
                if (!connection.signal.aborted) {
                  send({
                    status: response.status,
                    result: await response.json().catch(() => undefined),
                  })
                  if (!connection.signal.aborted) output.close()
                }
              } catch (error) {
                if (!connection.signal.aborted) output.error(error)
              }
            },
            cancel() {
              connection.abort()
            },
          }),
          {
            headers: {
              'Content-Type': 'application/x-ndjson',
              // no-transform keeps proxies and Next from compressing and buffering the stream.
              'Cache-Control': 'no-store, no-transform',
              'X-Accel-Buffering': 'no',
            },
          }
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
        const subject = `${req.user.collection ?? ''}:${String(req.user.id)}`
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

async function readCurrent(req: PayloadRequest, collection: string, id: number | string) {
  return req.payload.findByID({
    collection: collection as never,
    id,
    overrideAccess: false,
    depth: 0,
    req,
    draft: true,
    disableErrors: true,
  })
}

async function assertReusable(req: PayloadRequest, options: Options, assetId: string) {
  if (!options.cleanupEnabled) return
  const assetKey = createSanityAssetKey(options.projectId, options.dataset, assetId)
  if (!assetKey) throw new MediaError(sourceKey(assetId))
  await guardSanityAssetAssociation(req, { assetId, assetKey })
}

async function bodyHash(stream: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const hash = createHash('sha1')
  for await (const chunk of Readable.fromWeb(
    stream as unknown as import('node:stream/web').ReadableStream
  )) {
    signal.throwIfAborted()
    hash.update(chunk)
  }
  return hash.digest('hex')
}

function uploadStream(stream: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const body = Readable.fromWeb(stream as unknown as import('node:stream/web').ReadableStream)
  const cancel = () => body.destroy(signal.reason instanceof Error ? signal.reason : undefined)
  signal.addEventListener('abort', cancel, { once: true })
  body.once('close', () => signal.removeEventListener('abort', cancel))
  if (signal.aborted) cancel()
  return body
}

async function stageAsset(
  req: PayloadRequest,
  options: Options,
  client: SanityClient,
  result: Pick<NonNullable<NativeResult>, 'mimeType' | 'size' | 'width' | 'height' | 'body'>,
  sha1: string,
  filename: string,
  signal: AbortSignal,
  onUpload?: (fraction: number) => void
): Promise<SanityAsset> {
  const image = result.mimeType.startsWith('image/')
  const extension = result.mimeType === 'image/jpeg' ? 'jpg' : result.mimeType.split('/')[1]
  const expectedId = image
    ? `image-${sha1}-${result.width}x${result.height}-${extension}`
    : `file-${sha1}-${extension}`
  await assertReusable(req, options, expectedId)
  const uploadOptions = { filename, contentType: result.mimeType, timeout: 10_000 }
  let sent = 0
  const counted = onUpload
    ? result.body().pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            sent += chunk.length
            onUpload(Math.min(1, sent / result.size))
            controller.enqueue(chunk)
          },
        })
      )
    : result.body()
  const body = uploadStream(counted, signal)
  const raw = image
    ? await client.assets.upload('image', body, {
        ...uploadOptions,
        extract: [...SANITY_IMAGE_METADATA_EXTRACT],
      })
    : await client.assets.upload('file', body, uploadOptions)
  signal.throwIfAborted()
  if (
    raw.sha1hash !== sha1 ||
    raw._id !== expectedId ||
    raw.size !== result.size ||
    raw.mimeType !== result.mimeType ||
    raw._type !== (image ? 'sanity.imageAsset' : 'sanity.fileAsset')
  )
    throw new MediaError(K.nativeProcessingFailed)
  return raw as SanityAsset
}
