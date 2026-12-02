import { mediaTypeFromMimeType } from '@/core/asset-kind'
import { isSanityCompatibleHost } from '@/sanity/cdn'
import { rewriteToCdnOrigin } from '@/sanity/cdn/urls/rewriteToCdnOrigin'
import type { Asset } from './assets'
import { buildSanityImageUrl } from './buildSanityImageUrl'
import { isImagePath } from './imageParams'

function isLoopbackHostname(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return true
  if (/^127(?:\.\d{1,3}){3}$/.test(host)) return true

  const mappedIpv4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host)?.[1]
  if (mappedIpv4?.startsWith('127.')) return true

  const mappedHex = /^::ffff:([0-9a-f]{1,4}):[0-9a-f]{1,4}$/.exec(host)?.[1]
  const firstMappedGroup = mappedHex ? Number.parseInt(mappedHex, 16) : -1
  return firstMappedGroup >= 0x7f00 && firstMappedGroup <= 0x7fff
}

function isSafeCdnUrl(input: string, cdnBaseUrl?: string): boolean {
  try {
    const url = new URL(input)
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !isLoopbackHostname(url.hostname) &&
      isSanityCompatibleHost(input, { cdnBaseUrl })
    )
  } catch {
    return false
  }
}

/** Returns a direct Sanity file CDN URL for native browser playback. */
export function buildSanityVideoUrl(
  asset: Pick<Asset, 'focalX' | 'focalY' | 'mimeType' | 'url'> | null | undefined,
  cdnBaseUrl?: string
): string | null {
  if (!asset || mediaTypeFromMimeType(asset.mimeType) !== 'video') {
    return null
  }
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
      !isSafeCdnUrl(asset.url, cdnBaseUrl) ||
      !segments.includes('files') ||
      segments.includes('images')
    ) {
      return null
    }

    const cdnUrl = rewriteToCdnOrigin(asset.url, { cdnBaseUrl })
    return isSafeCdnUrl(cdnUrl, cdnBaseUrl) ? cdnUrl : null
  } catch {
    return null
  }
}

/** Returns a trusted Sanity image URL for a video poster, or null when unsafe. */
export function buildSanityVideoPosterUrl(
  asset: { url: string } | null | undefined,
  cdnBaseUrl?: string
): string | null {
  const inputUrl = asset?.url
  if (!inputUrl || !isSafeCdnUrl(inputUrl, cdnBaseUrl) || !isImagePath(inputUrl)) return null

  const posterUrl = buildSanityImageUrl(inputUrl, { cdnBaseUrl })
  return posterUrl && isSafeCdnUrl(posterUrl, cdnBaseUrl) && isImagePath(posterUrl)
    ? posterUrl
    : null
}
