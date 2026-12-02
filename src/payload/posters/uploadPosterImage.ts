import type { Buffer } from 'node:buffer'
import type { SanityClient } from '@sanity/client'
import { resolveSanityMediaFolder } from '@/core/config'
import type { JsonValue } from '@/core/contracts'
import { mapSanityUploadResult } from '@/payload/storage'
import type { SanityImageAsset } from '@/sanity/assets'
import { assignSanityAssetFolder } from '@/sanity/folders'
import type { PosterOptions } from './options'

export async function uploadPosterImage(
  client: SanityClient,
  bytes: Buffer,
  mimeType: string,
  filename: string
): Promise<SanityImageAsset | null> {
  const raw = await client.assets.upload('image', bytes, {
    contentType: mimeType,
    filename,
  })
  const asset = mapSanityUploadResult(raw as JsonValue)
  return asset._type === 'sanity.imageAsset' &&
    asset.size === bytes.byteLength &&
    asset.mimeType === mimeType
    ? asset
    : null
}

export async function assignPosterFolder(options: PosterOptions, assetId: string): Promise<void> {
  const folder = resolveSanityMediaFolder('poster', options.folder, options.folders)
  if (folder !== false) await assignSanityAssetFolder(options.client, assetId, folder)
}
