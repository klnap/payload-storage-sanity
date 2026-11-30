import { resolveHydratedMediaUrls, resolvePublicUrl } from '@/assets/delivery'
import type { Asset } from '@/consumers/assets'
import { mediaTypeFromMimeType } from '@/core/asset-kind'
import { getSanityAssetMetadata, type SanityImagePalette } from '@/sanity/assets'
import type { SanityMediaDocument } from '../document'
import { resolveLocalizedAlt } from './resolveLocalizedAlt'

export type DefaultPopulateMediaDocContext = {
  cdnBaseUrl?: string
  locale?: string | null
  includeImageDetails?: boolean
}

const PALETTE_KEYS = [
  'dominant',
  'vibrant',
  'darkVibrant',
  'lightVibrant',
  'muted',
  'darkMuted',
  'lightMuted',
] as const

function safePalette(value: unknown): SanityImagePalette | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const palette: SanityImagePalette = {}
  for (const key of PALETTE_KEYS) {
    const swatch = (value as Record<string, unknown>)[key]
    if (!swatch || typeof swatch !== 'object' || Array.isArray(swatch)) continue
    const { background, foreground, title, population } = swatch as Record<string, unknown>
    if (
      typeof background === 'string' &&
      typeof foreground === 'string' &&
      typeof title === 'string' &&
      typeof population === 'number' &&
      Number.isFinite(population)
    ) {
      palette[key] = { background, foreground, title, population }
    }
  }
  return Object.keys(palette).length ? palette : undefined
}

function addOptionalImageDetails(
  target: { palette?: SanityImagePalette; blurHash?: string; thumbHash?: string },
  metadata: ReturnType<typeof getSanityAssetMetadata>,
  enabled?: boolean
) {
  if (!enabled) return
  const palette = safePalette(metadata?.palette)
  if (palette) target.palette = palette
  if (typeof metadata?.blurHash === 'string') target.blurHash = metadata.blurHash
  if (typeof metadata?.thumbHash === 'string') target.thumbHash = metadata.thumbHash
}

function positiveDimension(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

export function defaultPopulateMediaDoc(
  doc: SanityMediaDocument,
  ctx: DefaultPopulateMediaDocContext = {}
): Asset | null {
  const id = doc.id
  if (id == null || id === '') {
    return null
  }

  const { url } = resolveHydratedMediaUrls(doc, ctx.cdnBaseUrl)
  if (!url) {
    return null
  }

  const assetMetadata = getSanityAssetMetadata(doc)
  const dimensions = assetMetadata?.dimensions
  const mediaType = mediaTypeFromMimeType(doc.mimeType)
  const video = mediaType === 'video'
  const width = positiveDimension(doc.width) ?? positiveDimension(dimensions?.width)
  const height = positiveDimension(doc.height) ?? positiveDimension(dimensions?.height)

  const alt = resolveLocalizedAlt(doc.alt, { locale: ctx.locale })

  const posterAsset = video ? doc.poster?.sanity?.asset : null
  const posterStatus = doc.sync?.poster
  const posterMissing = Boolean(
    posterAsset?._id &&
      posterStatus?.assetId === posterAsset._id &&
      (posterStatus.status === 'missing' || posterStatus.status === 'deleted')
  )
  const posterUrl =
    !posterMissing && posterAsset?._type === 'sanity.imageAsset'
      ? resolvePublicUrl({ sanity: { asset: posterAsset } }, { cdnBaseUrl: ctx.cdnBaseUrl })
      : null
  const posterDimensions = posterAsset?.metadata?.dimensions
  const posterWidth = positiveDimension(posterDimensions?.width)
  const posterHeight = positiveDimension(posterDimensions?.height)
  const posterLqip = posterAsset?.metadata?.lqip?.trim()

  const result: Asset = {
    id,
    url,
    filename: doc.filename ?? null,
    mimeType: doc.mimeType ?? null,
    filesize: typeof doc.filesize === 'number' ? doc.filesize : null,
    title: typeof doc.title === 'string' ? doc.title : null,
    focalX: doc.focalX ?? 50,
    focalY: doc.focalY ?? 50,
    alt,
    caption: resolveLocalizedAlt(doc.caption, { locale: ctx.locale }),
    credit: resolveLocalizedAlt(doc.credit, { locale: ctx.locale }),
    poster: posterUrl
      ? {
          url: posterUrl,
          ...(posterWidth ? { width: posterWidth } : {}),
          ...(posterHeight ? { height: posterHeight } : {}),
          ...(posterWidth && posterHeight && Number.isFinite(posterWidth / posterHeight)
            ? { aspectRatio: posterWidth / posterHeight }
            : {}),
          ...(posterLqip ? { lqip: posterLqip } : {}),
        }
      : null,
  }

  if (width != null) {
    result.width = width
  }
  if (height != null) {
    result.height = height
  }
  if (width && height && Number.isFinite(width / height)) {
    result.aspectRatio = width / height
  }

  const lqip = assetMetadata?.lqip?.trim()
  if (lqip) {
    result.lqip = lqip
  }
  addOptionalImageDetails(result, assetMetadata, ctx.includeImageDetails)
  if (result.poster && posterAsset?.metadata) {
    addOptionalImageDetails(result.poster, posterAsset.metadata, ctx.includeImageDetails)
  }

  return result
}
