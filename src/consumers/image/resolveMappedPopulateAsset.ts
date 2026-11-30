import type { Asset } from '@/consumers/assets'

/** Dot-separated path on a populated asset (e.g. `width`). */
export type SanityImageAssetPath = string

/** Maps fields on a custom-populated asset to {@link Asset}. */
export type SanityImageAssetMapping<_TAsset extends object = object> = {
  /** Required when using a mapping; must resolve to a non-empty image URL string. */
  url: SanityImageAssetPath
  id?: SanityImageAssetPath
  width?: SanityImageAssetPath
  height?: SanityImageAssetPath
  aspectRatio?: SanityImageAssetPath
  focalX?: SanityImageAssetPath
  focalY?: SanityImageAssetPath
  alt?: SanityImageAssetPath
  title?: SanityImageAssetPath
  caption?: SanityImageAssetPath
  credit?: SanityImageAssetPath
  mimeType?: SanityImageAssetPath
  filename?: SanityImageAssetPath
  filesize?: SanityImageAssetPath
  lqip?: SanityImageAssetPath
  posterUrl?: SanityImageAssetPath
}

function readPathValue<TAsset extends object>(asset: TAsset, path: SanityImageAssetPath): unknown {
  const segments = path.split('.').filter((segment) => segment.length > 0)
  let current: unknown = asset
  for (const segment of segments) {
    if (current == null || typeof current !== 'object') {
      return undefined
    }
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

function pickString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function pickAlt(value: unknown): string | null {
  return typeof value === 'string' ? value.trim() : null
}

function pickNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function pickId(value: unknown): string | number {
  if (typeof value === 'string' || typeof value === 'number') return value
  return ''
}

/**
 * Builds a {@link Asset} from `asset` using `mapping` without mutating `asset`.
 * Returns `null` when `asset` is missing or mapped `url` is absent/invalid (same contract as missing image data).
 */
export function resolveMappedPopulateAsset<TAsset extends object>(
  asset: TAsset | null | undefined,
  mapping: SanityImageAssetMapping<TAsset>
): Asset | null {
  if (asset == null) {
    return null
  }

  const url = pickString(readPathValue(asset, mapping.url))
  if (!url) {
    return null
  }

  const mapped: Asset = {
    id: mapping.id != null ? pickId(readPathValue(asset, mapping.id)) : '',
    url,
    filename:
      mapping.filename != null
        ? (pickString(readPathValue(asset, mapping.filename)) ?? null)
        : null,
    mimeType:
      mapping.mimeType != null
        ? (pickString(readPathValue(asset, mapping.mimeType)) ?? null)
        : null,
    filesize:
      mapping.filesize != null
        ? (pickNumber(readPathValue(asset, mapping.filesize)) ?? null)
        : null,
    title: mapping.title != null ? (pickString(readPathValue(asset, mapping.title)) ?? null) : null,
    alt: mapping.alt != null ? pickAlt(readPathValue(asset, mapping.alt)) : null,
    caption: mapping.caption != null ? pickAlt(readPathValue(asset, mapping.caption)) : null,
    credit: mapping.credit != null ? pickAlt(readPathValue(asset, mapping.credit)) : null,
    focalX: 50,
    focalY: 50,
    poster:
      mapping.posterUrl != null
        ? (() => {
            const posterUrl = pickString(readPathValue(asset, mapping.posterUrl))
            return posterUrl ? { url: posterUrl } : null
          })()
        : null,
  }

  if (mapping.width != null) {
    const width = pickNumber(readPathValue(asset, mapping.width))
    if (width != null) mapped.width = width
  }

  if (mapping.height != null) {
    const height = pickNumber(readPathValue(asset, mapping.height))
    if (height != null) mapped.height = height
  }

  if (mapping.aspectRatio != null) {
    const aspectRatio = pickNumber(readPathValue(asset, mapping.aspectRatio))
    if (aspectRatio != null) mapped.aspectRatio = aspectRatio
  }

  if (mapping.focalX != null) {
    const focalX = pickNumber(readPathValue(asset, mapping.focalX))
    if (focalX != null) mapped.focalX = focalX
  }

  if (mapping.focalY != null) {
    const focalY = pickNumber(readPathValue(asset, mapping.focalY))
    if (focalY != null) mapped.focalY = focalY
  }

  if (mapping.lqip != null) {
    const lqip = pickString(readPathValue(asset, mapping.lqip))
    if (lqip != null) mapped.lqip = lqip
  }

  return mapped
}

/** Applies optional mapping, or passes through a default-populated asset unchanged. */
export function resolveSanityImagePopulatedAsset<TAsset>(
  asset: TAsset | null | undefined,
  assetMapping?: SanityImageAssetMapping<TAsset & object> | undefined
): TAsset | Asset | null | undefined {
  if (!assetMapping) {
    return asset
  }

  if (asset == null || typeof asset !== 'object') return null
  return resolveMappedPopulateAsset(asset, assetMapping)
}
