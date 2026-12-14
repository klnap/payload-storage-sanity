import type {
  Asset,
  AssetImagePresentation,
  AssetPoster,
  AssetText,
} from '@klnap/payload-storage-sanity/consumers/next'

type PlaygroundDocument = {
  imageForRenderer?: unknown
  videoForRenderer?: unknown
  image?: unknown
  video?: unknown
} | null

type RecordValue = Record<string, unknown>

function isRecord(value: unknown): value is RecordValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readAssetText(value: unknown): AssetText {
  if (value === undefined || value === null || typeof value === 'string') return value ?? null
  if (!isRecord(value)) return null

  const localized: Record<string, string | null> = {}
  for (const [locale, text] of Object.entries(value)) {
    if (text !== null && typeof text !== 'string') return null
    localized[locale] = text
  }
  return localized
}

function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function readPositiveNumber(value: unknown): number | undefined {
  const number = readNumber(value)
  return number !== undefined && number > 0 ? number : undefined
}

function readImagePresentation(value: RecordValue): AssetImagePresentation {
  const width = readPositiveNumber(value.width)
  const height = readPositiveNumber(value.height)
  const aspectRatio = readPositiveNumber(value.aspectRatio)
  return {
    ...(width !== undefined && { width }),
    ...(height !== undefined && { height }),
    ...(aspectRatio !== undefined && { aspectRatio }),
    ...(typeof value.lqip === 'string' && { lqip: value.lqip }),
    ...(typeof value.blurHash === 'string' && { blurHash: value.blurHash }),
    ...(typeof value.thumbHash === 'string' && { thumbHash: value.thumbHash }),
  }
}

function readPoster(value: unknown): AssetPoster | null {
  if (!isRecord(value) || typeof value.url !== 'string') return null
  return { url: value.url, ...readImagePresentation(value) }
}

function readAsset(value: unknown): Asset | null {
  if (
    !isRecord(value) ||
    (typeof value.id !== 'string' && typeof value.id !== 'number') ||
    typeof value.url !== 'string'
  ) {
    return null
  }

  const mimeType = typeof value.mimeType === 'string' ? value.mimeType : null
  const focalX = readNumber(value.focalX)
  const focalY = readNumber(value.focalY)
  const filesize = readNumber(value.filesize)
  const poster = readPoster(value.poster)

  return {
    id: value.id,
    url: value.url,
    mimeType,
    filename: typeof value.filename === 'string' ? value.filename : null,
    filesize: filesize !== undefined && filesize >= 0 ? filesize : null,
    title: typeof value.title === 'string' ? value.title : null,
    alt: readAssetText(value.alt),
    caption: readAssetText(value.caption),
    credit: readAssetText(value.credit),
    focalX: focalX !== undefined && focalX >= 0 && focalX <= 100 ? focalX : 50,
    focalY: focalY !== undefined && focalY >= 0 && focalY <= 100 ? focalY : 50,
    poster,
    ...readImagePresentation(value),
  }
}

export function readPlaygroundMedia(document: PlaygroundDocument) {
  const image = readAsset(document?.imageForRenderer ?? document?.image)
  const video = readAsset(document?.videoForRenderer ?? document?.video)

  return {
    image: image?.mimeType?.startsWith('image/') ? image : null,
    video: video?.mimeType?.startsWith('video/') ? video : null,
  }
}
