import { isSanityCompatibleHost } from '@/sanity/cdn'
import { rewriteToCdnOrigin } from '@/sanity/cdn/urls/rewriteToCdnOrigin'
import type { MediaAsset } from './assets'

/** Returns a direct Sanity file CDN URL for native browser playback. */
export function buildSanityVideoUrl(
  asset: Pick<MediaAsset, 'focalX' | 'focalY' | 'mediaType' | 'url'> | null | undefined,
  cdnBaseUrl?: string
): string | null {
  if (asset?.mediaType !== 'video') return null
  if (
    !Number.isFinite(asset.focalX) ||
    asset.focalX < 0 ||
    asset.focalX > 100 ||
    !Number.isFinite(asset.focalY) ||
    asset.focalY < 0 ||
    asset.focalY > 100
  ) {
    return null
  }

  try {
    const url = new URL(asset.url)
    const segments = url.pathname.split('/').filter(Boolean)
    if (
      url.protocol !== 'https:' ||
      !isSanityCompatibleHost(asset.url, { cdnBaseUrl }) ||
      !segments.includes('files') ||
      segments.includes('images')
    ) {
      return null
    }

    return rewriteToCdnOrigin(asset.url, { cdnBaseUrl })
  } catch {
    return null
  }
}
