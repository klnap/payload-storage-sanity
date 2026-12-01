const defaults = {
  maxLongEdge: 2560,
  maxShortEdge: 1440,
  maxFrameRate: 60,
  removeAudio: false,
}

export const VIDEO_BITRATE_REFERENCE = {
  pixels: defaults.maxLongEdge * defaults.maxShortEdge,
  at30: 6_000_000,
  at60: 10_000_000,
}

export type VideoOptimizationOptions = Partial<typeof defaults & { bitrate: number }>

export type ResolvedVideoOptimization = false | (typeof defaults & { bitrate?: number })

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

export function resolveVideoOptimization(
  options: unknown,
  useDefault = true
): ResolvedVideoOptimization {
  if (options === false) return false
  const video = options === undefined ? undefined : object(options, '', ['video']).video
  if (video === false || (video === undefined && !useDefault)) return false
  const settings =
    video === undefined ? {} : object(video, '.video', [...Object.keys(defaults), 'bitrate'])
  const maxLongEdge = number(
    settings.maxLongEdge === undefined ? defaults.maxLongEdge : settings.maxLongEdge,
    '.video.maxLongEdge',
    2
  )
  const maxShortEdge = number(
    settings.maxShortEdge === undefined ? defaults.maxShortEdge : settings.maxShortEdge,
    '.video.maxShortEdge',
    2
  )
  if (maxShortEdge > maxLongEdge) invalid('.video.maxShortEdge', 'at most maxLongEdge')
  const removeAudio =
    settings.removeAudio === undefined ? defaults.removeAudio : settings.removeAudio
  if (typeof removeAudio !== 'boolean') invalid('.video.removeAudio', 'a boolean')
  return {
    maxLongEdge,
    maxShortEdge,
    maxFrameRate: number(
      settings.maxFrameRate === undefined ? defaults.maxFrameRate : settings.maxFrameRate,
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
