export type VideoOptimizationPreset = {
  label: string
  /** Maximum short edge in pixels, regardless of orientation. */
  maxResolution: number
  /** Target video bitrate in bits per second. */
  videoBitrate: number
  maxFps: number
}

export type VideoOptimizationOptions = {
  /** Replaces the built-in list of encoding presets. Original is always available. */
  presets?: Readonly<Record<string, VideoOptimizationPreset>>
  /** ID from the configured presets, or 'original'. */
  defaultPreset?: string
}

const defaults = {
  high: { label: 'High', maxResolution: 1440, videoBitrate: 8_000_000, maxFps: 30 },
  web: { label: 'Web', maxResolution: 1080, videoBitrate: 4_000_000, maxFps: 30 },
  compact: { label: 'Compact', maxResolution: 720, videoBitrate: 2_000_000, maxFps: 30 },
} satisfies Record<string, VideoOptimizationPreset>

export function resolveVideoOptimization(options?: false | VideoOptimizationOptions) {
  if (options === false) return false
  const presets = Object.entries(options?.presets ?? defaults).map(([id, preset]) => {
    if (
      id === 'original' ||
      !/^[a-zA-Z0-9_-]+$/.test(id) ||
      typeof preset?.label !== 'string' ||
      !preset.label.trim() ||
      !Number.isSafeInteger(preset.maxResolution) ||
      preset.maxResolution < 2 ||
      !Number.isSafeInteger(preset.videoBitrate) ||
      preset.videoBitrate <= 0 ||
      !Number.isFinite(preset.maxFps) ||
      preset.maxFps <= 0
    ) {
      throw new Error(`payload-storage-sanity: invalid admin.videoOptimization preset "${id}".`)
    }
    const { label, maxResolution, videoBitrate, maxFps } = preset
    return { id, label, maxResolution, videoBitrate, maxFps }
  })
  const defaultPreset = options?.defaultPreset ?? 'original'
  if (defaultPreset !== 'original' && !presets.some(({ id }) => id === defaultPreset)) {
    throw new Error(
      `payload-storage-sanity: unknown admin.videoOptimization default preset "${defaultPreset}".`
    )
  }
  return { defaultPreset, presets }
}

export type ResolvedVideoOptimization = ReturnType<typeof resolveVideoOptimization>
