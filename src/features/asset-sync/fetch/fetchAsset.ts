import type { SanityClient } from '@sanity/client'
import type { FetchSanityAssetResult, SanityAssetFetchCache } from '@/features/asset-sync'
import { classifyMedia } from '@/core/config'
import type { JsonValue } from '@/core/contracts'
import { mapSanityUploadToMedia } from '@/features/media/storage-adapter/mappers'
import type { SanityAsset } from '@/sanity/assets'
import { parseSanityAsset } from '@/sanity/client'

type SanityHttpError = Error & {
  statusCode?: number
  response?: { statusCode?: number }
}

function isNotFoundError(error: Error): boolean {
  // SAFETY: Candidate cast inspects optional statusCode/response properties on Sanity client error
  const candidate = error as SanityHttpError
  return candidate.statusCode === 404 || candidate.response?.statusCode === 404
}

async function fetchSanityAssetSafeOnce(
  client: SanityClient,
  assetId: string
): Promise<FetchSanityAssetResult> {
  const id = (assetId ?? '').trim()
  if (!id) {
    return { status: 'missing', message: 'Empty Sanity asset id' }
  }

  try {
    const document = await client.getDocument(id)
    if (document == null) {
      return { status: 'missing', message: 'Sanity asset not found' }
    }

    const parsed = parseSanityAsset(document as JsonValue)
    if (!parsed) {
      return { status: 'error', message: 'Sanity returned an invalid asset document' }
    }
    if (parsed._id !== id) {
      return { status: 'error', message: 'Sanity returned a different asset than requested' }
    }

    return {
      status: 'available',
      asset: parsed,
    }
  } catch (error) {
    if (error instanceof Error && isNotFoundError(error)) {
      return { status: 'missing', message: 'Sanity asset not found' }
    }

    return {
      status: 'error',
      message: error instanceof Error ? error.message : 'Failed to fetch Sanity asset',
    }
  }
}

/** Fetches a Sanity image asset without throwing when upstream is missing. */
export async function fetchSanityAssetSafe(
  client: SanityClient,
  assetId: string,
  cache?: SanityAssetFetchCache
): Promise<FetchSanityAssetResult> {
  if (!cache) {
    return fetchSanityAssetSafeOnce(client, assetId)
  }

  const key = (assetId ?? '').trim()
  const cached = cache.get(key)
  if (cached) {
    return cached
  }

  const pending = fetchSanityAssetSafeOnce(client, key)
  cache.set(key, pending)

  try {
    return await pending
  } catch (error) {
    cache.delete(assetId)
    throw error
  }
}

export function mediaPatchFromSanityAsset(
  asset: SanityAsset
): ReturnType<typeof mapSanityUploadToMedia> {
  const mediaType =
    asset._type === 'sanity.imageAsset'
      ? 'image'
      : classifyMedia({
          filename:
            asset.originalFilename || (asset.extension ? `asset.${asset.extension}` : asset._id),
          mimeType: asset.mimeType || undefined,
        }).mediaType
  return mapSanityUploadToMedia(
    asset,
    {
      filename: asset.originalFilename ?? asset._id,
      mimeType: asset.mimeType,
    },
    {},
    undefined,
    mediaType
  )
}
