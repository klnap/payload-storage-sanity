/**
 * Persistent ambient background for contained previews: the same media, blurred, behind the sharp
 * foreground. It never fetches anything the foreground does not already use or a tiny CDN variant.
 */
import { safeMediaUrl } from '../../mediaUrl'

const DATA_IMAGE = /^data:image\/(?:avif|gif|jpeg|png|webp);base64,[a-z0-9+/]+=*$/i
const SMALL_EDGE = 64

export type AmbientBackdropInput = {
  kind: 'image' | 'video'
  /** Existing Sanity LQIP, data URI or small CDN image. */
  lqip?: string
  /** The image the foreground already displays (cached), used when no smaller source exists. */
  image?: string
  /** The saved or pending poster of a video. */
  poster?: string
  mime?: string
  hasAlpha?: boolean
}

function safeSource(value: string | undefined) {
  const url = value?.trim()
  if (url && (DATA_IMAGE.test(url) || url.startsWith('blob:'))) return url
  return safeMediaUrl(url)
}

function smallSanityImage(image: string | undefined) {
  const source = safeSource(image)
  if (!source) return undefined
  try {
    const url = new URL(source)
    if (url.protocol !== 'https:' || url.hostname !== 'cdn.sanity.io') return undefined
    if (!url.pathname.startsWith('/images/')) return undefined
    for (const key of ['w', 'h', 'q', 'blur', 'fit']) url.searchParams.delete(key)
    url.searchParams.set('w', String(SMALL_EDGE))
    url.searchParams.set('q', '30')
    url.searchParams.set('fit', 'max')
    return url.toString()
  } catch {
    return undefined
  }
}

/** Transparent images keep their own presentation: a backdrop would show through them. */
function isOpaque(mime: string | undefined, hasAlpha: boolean | undefined) {
  return hasAlpha === false || (hasAlpha === undefined && /^image\/jpe?g$/i.test(mime ?? ''))
}

/** Returns the one source for the blurred layer, or `undefined` to keep the neutral surface. */
export function resolveAmbientBackdrop(input: AmbientBackdropInput) {
  if (input.kind === 'video') return safeSource(input.poster)
  if (!isOpaque(input.mime, input.hasAlpha)) return undefined
  return safeSource(input.lqip) ?? smallSanityImage(input.image) ?? safeSource(input.image)
}

/** True when a contained foreground leaves empty space in a frame of another ratio. */
export function hasLetterbox(mediaRatio: number, frameRatio: number) {
  if (!(mediaRatio > 0) || !(frameRatio > 0)) return true
  return Math.abs(Math.log(mediaRatio / frameRatio)) > 0.02
}

/** CSS `url()` value for the layer; quotes and backslashes are escaped as a CSS string. */
export function ambientBackdropImage(source: string) {
  return `url(${JSON.stringify(source)})`
}
