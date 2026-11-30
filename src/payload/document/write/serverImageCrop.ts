import { uploadEditsRequireBytesReupload } from '@/assets/uploadEdits'
import { createHash } from 'node:crypto'
import {
  APIError,
  type CollectionBeforeOperationHook,
  combineQueries,
  executeAccess,
  Forbidden,
  getLatestCollectionVersion,
} from 'payload'
import { lockMediaRow } from '@/payload/lifecycle/asset-lock/assetRowLock'
import { getUploadEditsFromRequest } from '@/payload/lifecycle/update'
import { readClientUploadContext } from '@/payload/upload-transport/clientUploadContext'
import {
  getSanityAssetId,
  getSanityAssetPath,
  type SanityAsset,
  type SanityAssetMediaRow,
} from '@/sanity/assets'

const MAX_CROP_BYTES = 16 * 1024 * 1024
const IMAGE_ID = /^image-([a-f0-9]{40})-([1-9][0-9]{0,5})x([1-9][0-9]{0,5})-(jpg|jpeg|png|webp)$/

function number(value: unknown): number {
  if (typeof value === 'number') return value
  return typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
}

function invalidCrop(): never {
  throw new APIError('Provide a non-empty crop inside the source image, in percent or pixels.', 400)
}

function resolveServerImageCrop(
  doc: SanityAssetMediaRow,
  projectId: string,
  dataset: string,
  crop: unknown
) {
  if (!/^[a-z0-9-]+$/i.test(projectId) || !/^[a-z0-9_-]+$/i.test(dataset))
    throw new APIError('Invalid Sanity tenant for server cropping.', 400)
  const match = IMAGE_ID.exec(getSanityAssetId(doc) ?? '')
  if (!match)
    throw new APIError('Server cropping requires an existing Sanity JPEG, PNG or WebP image.', 400)
  const [, hash, widthText, heightText, extension] = match
  const width = Number(widthText)
  const height = Number(heightText)
  const path = `images/${projectId}/${dataset}/${hash}-${width}x${height}.${extension}`
  if (getSanityAssetPath(doc) !== path)
    throw new APIError('The current image does not belong to the configured Sanity dataset.', 400)
  if (!crop || typeof crop !== 'object') invalidCrop()
  const coordinates = crop as Record<string, unknown>
  const unit = coordinates.unit ?? '%'
  if (unit !== '%' && unit !== 'px') invalidCrop()
  const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((key) => number(coordinates[key]))
  const limitX = unit === '%' ? 100 : width
  const limitY = unit === '%' ? 100 : height
  if (
    ![x, y, w, h].every(Number.isFinite) ||
    x < 0 ||
    y < 0 ||
    w <= 0 ||
    h <= 0 ||
    x + w > limitX + 1e-8 ||
    y + h > limitY + 1e-8
  )
    invalidCrop()
  const left = Math.round((x * width) / limitX)
  const top = Math.round((y * height) / limitY)
  const cropWidth = Math.round(((x + w) * width) / limitX) - left
  const cropHeight = Math.round(((y + h) * height) / limitY) - top
  if (cropWidth < 1 || cropHeight < 1 || cropWidth * cropHeight > 25_000_000) invalidCrop()
  const format = extension === 'jpeg' ? 'jpg' : extension
  const url = new URL(`https://cdn.sanity.io/${path}`)
  url.searchParams.set('rect', [left, top, cropWidth, cropHeight].join(','))
  url.searchParams.set('fm', format)
  return {
    url,
    format,
    mimeType: `image/${format === 'jpg' ? 'jpeg' : format}`,
    cropWidth,
    cropHeight,
  }
}

async function fetchCrop(url: URL, mimeType: string, limit: number) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15_000)
  try {
    const response = await fetch(url, { redirect: 'error', signal: controller.signal })
    if (
      !response.ok ||
      !response.body ||
      response.headers.get('content-type')?.split(';')[0] !== mimeType ||
      Number(response.headers.get('content-length')) > limit
    )
      throw new Error('Invalid image response')
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > limit) throw new Error('Image exceeds crop limit')
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }
    if (!size) throw new Error('Empty image response')
    return Buffer.concat(chunks, size)
  } catch {
    throw new APIError(
      'Could not retrieve a valid cropped image from Sanity within the size and time limits.',
      502
    )
  } finally {
    clearTimeout(timeout)
    controller.abort()
  }
}

// Temporary data is keyed by the Payload request, never read from caller-controlled context.
const preparedCrops = new WeakMap<
  object,
  { width: number; height: number; id: string; path: string; size: number; mimeType: string }
>()

export function verifyServerImageCrop(req: object, data: { width?: unknown; height?: unknown }) {
  const expected = preparedCrops.get(req)
  if (!expected) return
  if (data.width !== expected.width || data.height !== expected.height)
    throw new APIError('Sanity returned an image with unexpected crop dimensions.', 502)
}

export function verifyServerImageCropUpload(req: object, asset: SanityAsset) {
  const expected = preparedCrops.get(req)
  if (!expected) return
  preparedCrops.delete(req)
  if (
    asset._type !== 'sanity.imageAsset' ||
    asset._id !== expected.id ||
    asset.path !== expected.path ||
    asset.size !== expected.size ||
    asset.mimeType !== expected.mimeType
  )
    throw new APIError('Sanity did not acknowledge the expected cropped image asset.', 502)
}

export function createServerImageCropHook({
  projectId,
  dataset,
  maxSizeBytes,
}: {
  projectId: string
  dataset: string
  maxSizeBytes?: number
}): CollectionBeforeOperationHook {
  return async ({ args, collection, operation, overrideAccess, req }) => {
    if (operation !== 'update') return args
    const edits = getUploadEditsFromRequest(req)
    if (
      !edits ||
      (!uploadEditsRequireBytesReupload(edits) &&
        edits.widthInPixels == null &&
        edits.heightInPixels == null)
    )
      return args
    if (!('id' in args) || (typeof args.id !== 'string' && typeof args.id !== 'number'))
      throw new APIError('Server cropping requires an update by document ID.', 400)
    const { id } = args
    // Payload starts the transaction before beforeOperation, but runs access afterwards.
    // Authorize the same operation here before fetching or allocating any remote bytes.
    const access = overrideAccess
      ? true
      : await executeAccess({ id, data: args.data, req }, collection.access.update)
    if (!(await lockMediaRow(req, id)))
      throw new APIError('Server cropping requires a transaction-capable PostgreSQL adapter.', 400)
    const where = combineQueries(
      {
        and: [
          { id: { equals: id } },
          ...(collection.trash ? [{ deletedAt: { exists: false } }] : []),
        ],
      },
      access
    )
    const doc = await getLatestCollectionVersion({
      id,
      config: collection,
      payload: req.payload,
      req,
      query: { collection: collection.slug, locale: req.locale ?? undefined, where },
    })
    if (!doc) throw new Forbidden(req.t)
    if (
      !uploadEditsRequireBytesReupload(edits, { docWidth: doc.width, docHeight: doc.height }) &&
      edits.widthInPixels == null &&
      edits.heightInPixels == null
    )
      return args
    if (
      req.file ||
      readClientUploadContext(req) != null ||
      args.data?.deletedAt ||
      collection.upload.crop === false
    )
      throw new APIError(
        'Server cropping requires an existing image, with crop enabled and no replacement upload.',
        400
      )
    if (typeof edits.sourceAssetId !== 'string' || !IMAGE_ID.test(edits.sourceAssetId))
      throw new APIError(
        'Provide the source Sanity image asset ID in uploadEdits.sourceAssetId.',
        400
      )
    if (getSanityAssetId(doc) !== edits.sourceAssetId)
      throw new APIError('The Sanity image changed. Reload the media and select a new crop.', 409)
    const crop = resolveServerImageCrop(doc, projectId, dataset, edits.crop)
    // The crop path does not implement arbitrary resizes. Accept the native crop
    // dialog’s dimensions when they match the result, or the original dimensions.
    for (const [requested, actual, original] of [
      [edits.widthInPixels, crop.cropWidth, doc.width],
      [edits.heightInPixels, crop.cropHeight, doc.height],
    ]) {
      if (requested != null && number(requested) !== actual && number(requested) !== original)
        throw new APIError('Server cropping does not support a separate resize.', 400)
    }
    const data = await fetchCrop(
      crop.url,
      crop.mimeType,
      Math.min(maxSizeBytes ?? MAX_CROP_BYTES, MAX_CROP_BYTES)
    )
    const { uploadEdits: _, ...query } = req.query ?? {}
    req.query = query
    const name = String(doc.filename ?? 'image').replace(/\.[^.]+$/, '')
    req.file = {
      data,
      mimetype: crop.mimeType,
      name: `${name}-crop.${crop.format}`,
      size: data.length,
    }
    const hash = createHash('sha1').update(data).digest('hex')
    const identity = `${hash}-${crop.cropWidth}x${crop.cropHeight}`
    preparedCrops.set(req, {
      width: crop.cropWidth,
      height: crop.cropHeight,
      id: `image-${identity}-${crop.format}`,
      path: `images/${projectId}/${dataset}/${identity}.${crop.format}`,
      size: data.length,
      mimeType: crop.mimeType,
    })
    const x = number(edits.focalPoint?.x)
    const y = number(edits.focalPoint?.y)
    return {
      ...args,
      data: {
        ...args.data,
        ...(Number.isFinite(x) && x >= 0 && x <= 100 ? { focalX: x } : {}),
        ...(Number.isFinite(y) && y >= 0 && y <= 100 ? { focalY: y } : {}),
      },
    }
  }
}
