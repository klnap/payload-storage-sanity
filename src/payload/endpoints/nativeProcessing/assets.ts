import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import type { SanityClient } from '@sanity/client'
import type { PayloadRequest } from 'payload'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type { NativeResult } from '@/core/processing/nativeContract'
import { createSanityAssetKey } from '@/payload/lifecycle/assetCleanup/identity'
import { guardSanityAssetAssociation } from '@/payload/lifecycle/assetCleanup/runner'
import type { SanityAsset } from '@/sanity/assets'
import { SANITY_IMAGE_METADATA_EXTRACT } from '@/sanity/client'
import { sourceKey } from './source'
import type { NativeProcessingOptions } from './types'

const nodeStream = (stream: ReadableStream<Uint8Array>) =>
  Readable.fromWeb(stream as unknown as import('node:stream/web').ReadableStream)

export async function bodyHash(stream: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const hash = createHash('sha1')
  for await (const chunk of nodeStream(stream)) {
    signal.throwIfAborted()
    hash.update(chunk)
  }
  return hash.digest('hex')
}

function uploadStream(stream: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const body = nodeStream(stream)
  const cancel = () => body.destroy(signal.reason instanceof Error ? signal.reason : undefined)
  signal.addEventListener('abort', cancel, { once: true })
  body.once('close', () => signal.removeEventListener('abort', cancel))
  if (signal.aborted) cancel()
  return body
}

/** Refuses an asset id that cleanup already tracks as associated with another document. */
export async function assertReusable(
  req: PayloadRequest,
  options: NativeProcessingOptions,
  assetId: string
) {
  if (!options.cleanupEnabled) return
  const assetKey = createSanityAssetKey(options.projectId, options.dataset, assetId)
  if (!assetKey) throw new MediaError(sourceKey(assetId))
  await guardSanityAssetAssociation(req, { assetId, assetKey })
}

export async function stageAsset(
  req: PayloadRequest,
  options: NativeProcessingOptions,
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
