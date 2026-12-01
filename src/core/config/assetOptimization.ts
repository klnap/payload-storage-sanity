const videoDefaults = {
  maxLongEdge: 2560,
  maxShortEdge: 1440,
  maxFrameRate: 60,
  removeAudio: false,
}

export const VIDEO_BITRATE_REFERENCE = {
  pixels: videoDefaults.maxLongEdge * videoDefaults.maxShortEdge,
  at30: 6_000_000,
  at60: 10_000_000,
}

export type VideoOptimizationOptions = Partial<typeof videoDefaults & { bitrate: number }>

export type ResolvedVideoOptimization = false | (typeof videoDefaults & { bitrate?: number })

const imageDefaults = { maxLongEdge: 4096 }
export type ImageOptimizationOptions = Partial<typeof imageDefaults>
export type ResolvedImageOptimization = false | typeof imageDefaults

export type AssetOptimizationOptions =
  | false
  | {
      /** Override the image edge limit. Use false to keep original uploads. */
      image?: false | ImageOptimizationOptions
      /** Override individual video limits. Use false to keep original uploads. */
      video?: false | VideoOptimizationOptions
    }

function invalid(path: string, expected: string): never {
  throw new Error(`payload-storage-sanity: optimization${path} must be ${expected}.`)
}

function object(value: unknown, path: string, keys: string[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    return invalid(path, 'a plain object')
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) invalid(`${path}.${key}`, 'omitted (unknown option)')
  }
  return value as Record<string, unknown>
}

function number(value: unknown, path: string, min: number, integer = true) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < min ||
    value <= 0 ||
    (integer && !Number.isSafeInteger(value))
  ) {
    return invalid(
      path,
      min > 1
        ? `an integer of at least ${min}`
        : integer
          ? 'a positive integer'
          : 'a positive finite number'
    )
  }
  return value
}

export function resolveAssetOptimization(options: unknown, useDefaults = true) {
  if (options === false) return { image: false, video: false } as const
  const { image, video } = options === undefined ? {} : object(options, '', ['image', 'video'])
  return {
    image: resolveImageOptimization(image, useDefaults),
    video: resolveVideoOptimization(video, useDefaults),
  }
}

function resolveImageOptimization(image: unknown, useDefault: boolean): ResolvedImageOptimization {
  if (image === false || (image === undefined && !useDefault)) return false
  const settings = image === undefined ? {} : object(image, '.image', ['maxLongEdge'])
  return {
    maxLongEdge: number(
      settings.maxLongEdge === undefined ? imageDefaults.maxLongEdge : settings.maxLongEdge,
      '.image.maxLongEdge',
      1
    ),
  }
}

function resolveVideoOptimization(video: unknown, useDefault: boolean): ResolvedVideoOptimization {
  if (video === false || (video === undefined && !useDefault)) return false
  const settings =
    video === undefined ? {} : object(video, '.video', [...Object.keys(videoDefaults), 'bitrate'])
  const maxLongEdge = number(
    settings.maxLongEdge === undefined ? videoDefaults.maxLongEdge : settings.maxLongEdge,
    '.video.maxLongEdge',
    2
  )
  const maxShortEdge = number(
    settings.maxShortEdge === undefined ? videoDefaults.maxShortEdge : settings.maxShortEdge,
    '.video.maxShortEdge',
    2
  )
  const removeAudio =
    settings.removeAudio === undefined ? videoDefaults.removeAudio : settings.removeAudio
  if (typeof removeAudio !== 'boolean') invalid('.video.removeAudio', 'a boolean')
  return {
    maxLongEdge,
    maxShortEdge,
    maxFrameRate: number(
      settings.maxFrameRate === undefined ? videoDefaults.maxFrameRate : settings.maxFrameRate,
      '.video.maxFrameRate',
      0,
      false
    ),
    removeAudio,
    ...(settings.bitrate === undefined
      ? {}
      : { bitrate: number(settings.bitrate, '.video.bitrate', 1) }),
  }
}
