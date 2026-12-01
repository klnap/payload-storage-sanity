const presets = {
  '720p': [1280, 720, 2_500_000, 4_000_000],
  '1080p': [1920, 1080, 4_000_000, 6_000_000],
  '1440p': [2560, 1440, 6_000_000, 10_000_000],
} as const

export type VideoOptimizationPreset = keyof typeof presets

type VideoSettings = {
  maxLongEdge: number
  maxShortEdge: number
  maxFrameRate: number
  /** Target video bitrate in bits per second. */
  bitrate: number
  removeAudio: boolean
}

export type VideoOptimizationOptions =
  | { preset: VideoOptimizationPreset; overrides?: Partial<VideoSettings>; custom?: never }
  | { custom: VideoSettings; preset?: never; overrides?: never }

const defaultVideo = { preset: '1440p' } satisfies VideoOptimizationOptions

export type ResolvedVideoOptimization =
  | false
  | (Omit<VideoSettings, 'bitrate'> & {
      bitrate: number | { width: number; height: number; at30: number; at60: number }
    })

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

export function resolveVideoOptimization(
  options: unknown,
  useDefault = true
): ResolvedVideoOptimization {
  if (options === false) return false
  const video = options === undefined ? undefined : object(options, '', ['video']).video
  if (video === false || (video === undefined && !useDefault)) return false
  const config = object(video === undefined ? defaultVideo : video, '.video', [
    'preset',
    'custom',
    'overrides',
  ])
  const isPreset = Object.hasOwn(config, 'preset')
  if (isPreset === Object.hasOwn(config, 'custom')) {
    return invalid('.video', 'configured with exactly one of preset or custom')
  }
  if (!isPreset && Object.hasOwn(config, 'overrides')) {
    return invalid('.video.overrides', 'omitted for custom settings')
  }
  const path = isPreset ? '.video.overrides' : '.video.custom'
  const settings = object(
    isPreset ? (config.overrides === undefined ? {} : config.overrides) : config.custom,
    path,
    ['maxLongEdge', 'maxShortEdge', 'maxFrameRate', 'bitrate', 'removeAudio']
  )
  const preset = config.preset
  if (isPreset && (typeof preset !== 'string' || !Object.hasOwn(presets, preset))) {
    return invalid('.video.preset', 'one of 720p, 1080p or 1440p')
  }
  const reference = isPreset ? presets[preset as VideoOptimizationPreset] : undefined
  function number(key: keyof VideoSettings, fallback?: number) {
    const value = Object.hasOwn(settings, key) ? settings[key] : fallback
    const frames = key === 'maxFrameRate'
    const min = key === 'maxLongEdge' || key === 'maxShortEdge' ? 2 : 0
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      (min ? value < min : value <= min) ||
      (!frames && !Number.isSafeInteger(value))
    ) {
      return invalid(
        `${path}.${key}`,
        min
          ? 'an integer of at least 2'
          : frames
            ? 'a positive finite number'
            : 'a positive integer'
      )
    }
    return value
  }
  const maxLongEdge = number('maxLongEdge', reference?.[0])
  const maxShortEdge = number('maxShortEdge', reference?.[1])
  if (maxShortEdge > maxLongEdge) invalid(`${path}.maxShortEdge`, 'at most maxLongEdge')
  const removeAudio = Object.hasOwn(settings, 'removeAudio')
    ? settings.removeAudio
    : isPreset
      ? false
      : undefined
  if (typeof removeAudio !== 'boolean') invalid(`${path}.removeAudio`, 'a boolean')

  return {
    maxLongEdge,
    maxShortEdge,
    maxFrameRate: number('maxFrameRate', reference ? 60 : undefined),
    bitrate:
      reference && !Object.hasOwn(settings, 'bitrate')
        ? { width: reference[0], height: reference[1], at30: reference[2], at60: reference[3] }
        : number('bitrate'),
    removeAudio,
  }
}
