import type { Asset } from '@/consumers/assets'
import { isSanityCompatibleHost } from '@/sanity/cdn'

const IMAGE_ASSET_PATH = /\.(avif|gif|jpe?g|png|svg|tiff?|webp)$/i

function isPositiveOptionalNumber(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value) && value > 0)
}

function isAssetShape(value: unknown): value is Asset {
  if (value == null || typeof value !== 'object') return false
  const id = Reflect.get(value, 'id')
  const url = Reflect.get(value, 'url')
  const focalX = Reflect.get(value, 'focalX')
  const focalY = Reflect.get(value, 'focalY')
  const alt = Reflect.get(value, 'alt')
  const mimeType = Reflect.get(value, 'mimeType')
  const text = (value: unknown) =>
    value === null ||
    typeof value === 'string' ||
    (value != null && typeof value === 'object' && !Array.isArray(value))
  return (
    (typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id))) &&
    typeof url === 'string' &&
    url.trim().length > 0 &&
    typeof focalX === 'number' &&
    Number.isFinite(focalX) &&
    focalX >= 0 &&
    focalX <= 100 &&
    typeof focalY === 'number' &&
    Number.isFinite(focalY) &&
    focalY >= 0 &&
    focalY <= 100 &&
    text(alt) &&
    text(Reflect.get(value, 'caption')) &&
    text(Reflect.get(value, 'credit')) &&
    (Reflect.get(value, 'title') === null || typeof Reflect.get(value, 'title') === 'string') &&
    (Reflect.get(value, 'filename') === null ||
      typeof Reflect.get(value, 'filename') === 'string') &&
    (mimeType === null || typeof mimeType === 'string') &&
    (Reflect.get(value, 'filesize') === null ||
      (typeof Reflect.get(value, 'filesize') === 'number' &&
        Number.isFinite(Reflect.get(value, 'filesize')) &&
        Reflect.get(value, 'filesize') >= 0)) &&
    (Reflect.get(value, 'poster') === null ||
      (Reflect.get(value, 'poster') != null &&
        typeof Reflect.get(Reflect.get(value, 'poster'), 'url') === 'string')) &&
    isPositiveOptionalNumber(Reflect.get(value, 'width')) &&
    isPositiveOptionalNumber(Reflect.get(value, 'height')) &&
    isPositiveOptionalNumber(Reflect.get(value, 'aspectRatio')) &&
    (Reflect.get(value, 'lqip') === undefined || typeof Reflect.get(value, 'lqip') === 'string')
  )
}

/** Internal fail-closed validation before passing media to Next Image. */
export function resolveRenderableAsset(value: unknown, cdnBaseUrl?: string): Asset | null {
  try {
    if (!isAssetShape(value)) return null
    const url = new URL(value.url)
    const segments = url.pathname.split('/').filter(Boolean)
    if (
      (value.mimeType !== null && !value.mimeType.toLowerCase().startsWith('image/')) ||
      url.protocol !== 'https:' ||
      !isSanityCompatibleHost(value.url, { cdnBaseUrl }) ||
      !segments.includes('images') ||
      segments.includes('files') ||
      !IMAGE_ASSET_PATH.test(url.pathname)
    ) {
      return null
    }
    return value
  } catch {
    return null
  }
}
