import type { PayloadRequest } from 'payload'
import type { UploadTransport } from '@/core/config'
import { SANITY_STORAGE_I18N_KEYS as K, type SanityStorageI18nKey } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'
import type { UploadTicketRequest } from '@/payload/upload-transport/endpoints'
import { SANITY_UPLOAD_FINALIZATION_SUFFIX } from '@/payload/upload-transport/sessionCollection'
import type { SanityAsset } from '@/sanity/assets'
import { fetchSanityOriginalImage } from '@/sanity/cdn'
import { verifyFinalizableSanityUploadContext } from '@/transports/protocol'
import { fail } from './errors'
import { getClaim } from './persistence'
import { requestBodyIsEmpty } from './request'
import type { Guard, NativeProcessingOptions, Preparation } from './types'

// Source and asset-identity failures name the media that was being read.
export const sourceKey = (assetId?: string): SanityStorageI18nKey =>
  assetId?.startsWith('image-') ? K.imageSourceUnavailable : K.videoProcessingInput

const assetIdPattern =
  /^(?:image-[a-f0-9]{40}-[1-9][0-9]{0,5}x[1-9][0-9]{0,5}|file-[a-f0-9]{40})-[a-z0-9]{1,12}$/
const tenantPattern = /^[a-z0-9_-]+$/i

/** Derives the CDN URL of a stored asset and rejects any asset whose identity does not match its path. */
export function sourcePath(asset: SanityAsset, projectId: string, dataset: string) {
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

type SourceAdmission = { storedId: string | undefined; originalTransferNonce: string | undefined }

/**
 * Resolves where the bytes come from: a signed external transfer, an existing asset for a crop
 * or optimization of the same document, or the request body. Returns a response on rejection.
 */
export async function admitSource(args: {
  req: PayloadRequest
  options: NativeProcessingOptions
  target: UploadTicketRequest
  subject: string
  guard: Guard | null | undefined
  signal: AbortSignal
  external: unknown
  sourceAssetId: string | undefined
}): Promise<SourceAdmission | Response> {
  const { req, options, target, subject, guard, signal, external, sourceAssetId } = args
  if (external !== undefined) {
    const transport = options.transport
    if (!transport || sourceAssetId || !(await requestBodyIsEmpty(req.body, signal)))
      return fail(400, K.videoProcessingInput)
    const verified = await verifyExternalClaim(req, transport, target, subject, external, options)
    if (!verified) return fail(403, K.apiForbidden)
    return { storedId: verified.assetId, originalTransferNonce: verified.nonce }
  }
  if (sourceAssetId !== undefined) {
    if (
      !guard?.assetId ||
      guard.assetId !== sourceAssetId ||
      !(await requestBodyIsEmpty(req.body, signal))
    )
      return fail(409, K.uploadVideoCropSourceChanged)
    return { storedId: sourceAssetId, originalTransferNonce: undefined }
  }
  if (!req.body || options.transport) return fail(400, K.videoProcessingInput)
  return { storedId: undefined, originalTransferNonce: undefined }
}

async function verifyExternalClaim(
  req: PayloadRequest,
  transport: UploadTransport,
  target: UploadTicketRequest,
  subject: string,
  external: unknown,
  options: NativeProcessingOptions
) {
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
    return undefined
  return { assetId: receipt.assetId, nonce: ticket.nonce }
}

/** Reads the stored original from Sanity's CDN. Returns a response when the asset no longer matches. */
export async function readStoredSource(
  job: Pick<Preparation, 'req' | 'options' | 'target' | 'media' | 'signal' | 'client'>,
  storedId: string,
  stagedSource: boolean
): Promise<{ source: ReadableStream<Uint8Array>; asset: SanityAsset } | Response> {
  const { req, options, target, media, signal, client } = job
  const asset = await client.getDocument<SanityAsset>(storedId, { signal })
  if (
    !asset ||
    asset._id !== storedId ||
    asset.size !== target.size ||
    asset.mimeType !== target.mimeType
  )
    return fail(409, K.uploadVideoCropSourceChanged)
  // Only video editing reads byte ranges; an image source is one bounded complete response.
  const sourceFailure = media === 'image' ? K.imageSourceUnavailable : K.videoSourceRangeFailed
  const url = sourcePath(asset, options.projectId, options.dataset)
  const upstream = await (media === 'image' && stagedSource
    ? fetchSanityOriginalImage(url, client.config().token, { signal })
    : fetch(url, { cache: 'no-store', redirect: 'error', signal })
  ).catch(() => {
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
  return { source: upstream.body, asset }
}
