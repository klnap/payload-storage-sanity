import { mediaTypeFromMimeType } from '@/core/asset-kind'
import { classifyMedia } from '@/core/config/uploadClassification'
import { SANITY_STORAGE_I18N_KEYS as K, type SanityStorageI18nKey } from '@/core/i18n'
import { englishMediaText } from '@/core/i18n/translate'
import { isSanityCompatibleHost } from '@/sanity/cdn'
import { DEFAULT_VIDEO_RATIO, resolveVideoDimensions } from '../videoDimensions'
import { safeMediaUrl } from '../mediaUrl'
import { resolveAmbientBackdrop } from '../upload/preview/ambientBackdrop'
import { getSanityHasAlpha, getSanityLqip } from './lqip'

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\.[\w-]+)?$/i
export type MediaFamily =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'document'
  | 'sheet'
  | 'slides'
  | 'text'
  | 'code'
  | 'archive'
  | 'file'

// MIME type is the primary signal; the extension decides only when the MIME type is unknown.
const mimeFamilies: Record<string, MediaFamily> = {
  'application/pdf': 'pdf',
  'application/msword': 'document',
  'application/rtf': 'document',
  'text/rtf': 'document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'document',
  'application/vnd.oasis.opendocument.text': 'document',
  'application/vnd.ms-excel': 'sheet',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'sheet',
  'application/vnd.oasis.opendocument.spreadsheet': 'sheet',
  'text/csv': 'sheet',
  'application/vnd.ms-powerpoint': 'slides',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'slides',
  'application/vnd.oasis.opendocument.presentation': 'slides',
  'text/plain': 'text',
  'text/markdown': 'text',
  'application/json': 'code',
  'application/xml': 'code',
  'text/xml': 'code',
  'text/html': 'code',
  'text/css': 'code',
  'text/javascript': 'code',
  'application/javascript': 'code',
  'application/typescript': 'code',
  'application/zip': 'archive',
  'application/x-zip-compressed': 'archive',
  'application/x-rar-compressed': 'archive',
  'application/vnd.rar': 'archive',
  'application/x-tar': 'archive',
  'application/gzip': 'archive',
  'application/x-gzip': 'archive',
  'application/x-7z-compressed': 'archive',
}

const extensionFamilies: Record<string, MediaFamily> = {
  pdf: 'pdf',
  doc: 'document',
  docx: 'document',
  odt: 'document',
  rtf: 'document',
  xls: 'sheet',
  xlsx: 'sheet',
  csv: 'sheet',
  ods: 'sheet',
  ppt: 'slides',
  pptx: 'slides',
  odp: 'slides',
  txt: 'text',
  md: 'text',
  json: 'code',
  xml: 'code',
  html: 'code',
  css: 'code',
  js: 'code',
  ts: 'code',
  zip: 'archive',
  rar: 'archive',
  tar: 'archive',
  gz: 'archive',
  '7z': 'archive',
}

const familyFormats: Record<MediaFamily, SanityStorageI18nKey> = {
  image: K.uploadKindImage,
  video: K.uploadKindVideo,
  audio: K.uploadKindAudio,
  pdf: K.galleryFormatPdf,
  document: K.galleryFormatDocument,
  sheet: K.galleryFormatSheet,
  slides: K.galleryFormatSlides,
  text: K.galleryFormatText,
  code: K.galleryFormatCode,
  archive: K.galleryFormatArchive,
  file: K.uploadKindFile,
}

const untitledAssetLabels = {
  image: K.galleryUntitledImage,
  video: K.galleryUntitledVideo,
  audio: K.galleryUntitledAudio,
  file: K.galleryUntitledFile,
} as const

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function altText(value: unknown, locale: string | undefined) {
  if (typeof value === 'string') return text(value)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  if (locale && locale in value) {
    return text(Reflect.get(value, locale))
  }
  return ''
}

function lqipURL(doc: Record<string, unknown>, imageURL?: string) {
  const value = text(doc.lqip) || getSanityLqip(doc)

  if (/^data:image\/(?:avif|gif|jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(value)) return value

  const thumbnail = safeMediaUrl(imageURL)
  if (!thumbnail) return undefined

  try {
    const url = new URL(thumbnail)
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'cdn.sanity.io' ||
      !url.pathname.startsWith('/images/')
    ) {
      return undefined
    }

    url.searchParams.delete('w')
    url.searchParams.delete('h')
    url.searchParams.delete('q')
    url.searchParams.delete('blur')
    url.searchParams.set('w', '24')
    url.searchParams.set('q', '20')
    url.searchParams.set('blur', '40')
    return url.toString()
  } catch {
    return undefined
  }
}

function fileExtension(filename: string) {
  return filename.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase()
}

function fileFamily(filename: string, mime: string): MediaFamily {
  const extension = fileExtension(filename)
  const byMime = mimeFamilies[mime]
  const byExtension = extension ? extensionFamilies[extension] : undefined
  // Office files are ZIP containers, so detectors often report them as archives.
  if (byMime === 'archive' && byExtension && byExtension !== 'archive') return byExtension
  return byMime ?? byExtension ?? 'file'
}

function fileSize(bytes: unknown) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return undefined
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${unit && value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

// Storage adapters keep the uploaded name on the provider asset, not always on `filename`.
function sanityOriginalFilename(doc: Record<string, unknown>) {
  const sanity = doc.sanity
  const asset = sanity && typeof sanity === 'object' ? Reflect.get(sanity, 'asset') : undefined
  return asset && typeof asset === 'object' ? text(Reflect.get(asset, 'originalFilename')) : ''
}

function urlFilename(url: string | undefined) {
  const last = (url ?? '').split(/[?#]/, 1)[0]?.split('/').pop() ?? ''
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}

export function presentMedia(
  doc: Record<string, unknown>,
  locale?: string,
  cdnBaseUrl?: string,
  translate: (key: SanityStorageI18nKey) => string = englishMediaText
) {
  const filename = text(doc.filename)
  const originalName = sanityOriginalFilename(doc)
  const alt = altText(doc.alt, locale)
  const thumbnail = safeMediaUrl(doc.thumbnailURL)
  const original = safeMediaUrl(doc.url)
  const mime = text(doc.mimeType).toLowerCase()
  const candidate = `${filename} ${original?.split(/[?#]/, 1)[0] ?? ''}`
  const fallbackName = filename || originalName || urlFilename(original) || urlFilename(thumbnail)
  const kind =
    !mime.includes('/') || mime === 'application/octet-stream'
      ? classifyMedia({ filename: fallbackName }).mediaType
      : mediaTypeFromMimeType(mime)
  const family: MediaFamily = kind === 'file' ? fileFamily(filename || originalName, mime) : kind
  const videoDimensions = kind === 'video' ? resolveVideoDimensions(doc) : undefined
  const displayRatio =
    typeof doc.width === 'number' &&
    typeof doc.height === 'number' &&
    Number.isFinite(doc.width) &&
    Number.isFinite(doc.height) &&
    doc.width > 0 &&
    doc.height > 0
      ? doc.width / doc.height
      : // Documents are portrait by convention; this is a layout hint, not file metadata.
        kind === 'file'
        ? 3 / 4
        : 4 / 3
  const ratio = videoDimensions
    ? videoDimensions.width / videoDimensions.height
    : kind === 'video'
      ? DEFAULT_VIDEO_RATIO
      : displayRatio
  // Title first, then the original filename, so identical files stay distinguishable; UUIDs never become labels.
  const name = [
    text(doc.title),
    originalName,
    filename,
    text(doc.name),
    alt,
    urlFilename(original),
  ].find((value) => value && !uuid.test(value))
  const isSVG = mime === 'image/svg+xml' || /\.svg(?:\s|$)/i.test(candidate)
  const lqip = kind === 'image' && !isSVG ? lqipURL(doc, thumbnail ?? original) : undefined
  const size = kind === 'image' ? undefined : fileSize(doc.filesize)
  const extension = fileExtension(filename || originalName || urlFilename(original))
  const poster = doc.poster
  const posterSanity =
    poster && typeof poster === 'object' ? Reflect.get(poster, 'sanity') : undefined
  const posterAsset =
    posterSanity && typeof posterSanity === 'object'
      ? Reflect.get(posterSanity, 'asset')
      : undefined
  const posterUrl =
    posterAsset && typeof posterAsset === 'object'
      ? safeImageUrl(safeMediaUrl(Reflect.get(posterAsset, 'url')), cdnBaseUrl)
      : undefined
  const posterTimestamp =
    poster && typeof poster === 'object' ? Reflect.get(poster, 'timestamp') : undefined

  const backdrop =
    kind === 'image' || kind === 'video'
      ? resolveAmbientBackdrop({
          kind,
          lqip,
          image: thumbnail ?? original,
          poster: posterUrl,
          mime,
          hasAlpha: isSVG ? true : getSanityHasAlpha(doc),
        })
      : undefined

  return {
    kind,
    family,
    label: name || translate(untitledAssetLabels[kind]),
    ...(kind !== 'image' ? { format: translate(familyFormats[family]) } : {}),
    ...(extension ? { extension } : {}),
    ...(originalName ? { originalName } : {}),
    ...(size ? { size } : {}),
    ratio: Number.isFinite(ratio) && ratio > 0 ? ratio : 4 / 3,
    thumbnail: kind === 'image' ? (thumbnail ?? original) : undefined,
    ...(kind === 'video'
      ? { videoUrl: safeVideoUrl(original, cdnBaseUrl), poster: posterUrl }
      : {}),
    ...(typeof posterTimestamp === 'number' &&
    Number.isFinite(posterTimestamp) &&
    posterTimestamp >= 0
      ? { posterTimestamp }
      : {}),
    ...(lqip ? { lqip } : {}),
    ...(backdrop ? { backdrop } : {}),
  }
}

function safeVideoUrl(value?: string, cdnBaseUrl?: string): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'https:' &&
      isSanityCompatibleHost(value, { cdnBaseUrl }) &&
      url.pathname.split('/').includes('files') &&
      !url.pathname.split('/').includes('images')
      ? url.toString()
      : undefined
  } catch {
    return undefined
  }
}

function safeImageUrl(value: string | undefined, cdnBaseUrl?: string): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'https:' &&
      isSanityCompatibleHost(value, { cdnBaseUrl }) &&
      url.pathname.split('/').includes('images')
      ? url.toString()
      : undefined
  } catch {
    return undefined
  }
}
