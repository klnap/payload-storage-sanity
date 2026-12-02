import { createHash } from 'node:crypto'
import type { JsonObject } from '@/core/contracts'
import { sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'

export type SanityAssetIdentity = {
  projectId: string
  dataset: string
  assetId: string
  assetKey: string
}

export function createSanityAssetKey(
  projectId: string,
  dataset: string,
  assetId: string
): string | null {
  if (!projectId || !dataset || !sanityAssetHashFromId(assetId)) return null
  return createHash('sha256')
    .update(JSON.stringify([projectId, dataset, assetId]))
    .digest('hex')
}

export function resolveSanityAssetIdentity(
  asset: unknown,
  projectId: string,
  dataset: string
): SanityAssetIdentity | null {
  if (asset == null || typeof asset !== 'object' || Array.isArray(asset)) return null
  const record = asset as JsonObject
  const assetId = record._id
  const url = record.url
  if (typeof assetId !== 'string') return null
  const hash = sanityAssetHashFromId(assetId)
  if (!hash) return null
  if (record.sha1hash !== undefined && record.sha1hash !== hash) return null
  if (typeof url !== 'string') return null

  let pathname: string
  try {
    const parsedUrl = new URL(url)
    if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'cdn.sanity.io') return null
    pathname = parsedUrl.pathname
  } catch {
    return null
  }
  const [empty, assetType, urlProjectId, urlDataset, filename, ...extra] = pathname.split('/')
  if (
    empty !== '' ||
    (assetType !== 'images' && assetType !== 'files') ||
    (assetId.startsWith('image-') ? assetType !== 'images' : assetType !== 'files') ||
    urlProjectId !== projectId ||
    urlDataset !== dataset ||
    !filename ||
    extra.length > 0
  ) {
    return null
  }

  const key = createSanityAssetKey(projectId, dataset, assetId)
  if (!key) return null
  return { projectId, dataset, assetId, assetKey: key }
}
