import type {
  ResolvedVideoOptimization,
  VideoOptimizationPreset,
} from '@/core/config/videoOptimization'
import type { SANITY_STORAGE_I18N_KEYS } from '@/core/i18n'

type SanityStorageI18nKey = (typeof SANITY_STORAGE_I18N_KEYS)[keyof typeof SANITY_STORAGE_I18N_KEYS]

export class VideoProcessingError extends Error {
  constructor(
    readonly key: SanityStorageI18nKey,
    readonly vars?: Record<string, string>
  ) {
    super(key)
  }
}

export type VideoOptimization = {
  preset?: VideoOptimizationPreset
  removeAudio: boolean
}

export function configuredVideoOptimization(
  config: ResolvedVideoOptimization
): VideoOptimization | undefined {
  if (!config) return
  const preset = config.presets.find(({ id }) => id === config.defaultPreset)
  return preset ? { preset, removeAudio: false } : undefined
}

export function fitsVideoPreset(width: number, height: number, maxResolution: number) {
  return (
    Math.min(width, height) <= maxResolution &&
    Math.max(width, height) <= Math.floor((maxResolution * 16) / 9)
  )
}

export function videoPresetDimensions(width: number, height: number, maxResolution: number) {
  const scale = Math.min(
    1,
    maxResolution / Math.min(width, height),
    Math.floor((maxResolution * 16) / 9) / Math.max(width, height)
  )
  return {
    width: 2 * Math.floor((width * scale) / 2),
    height: 2 * Math.floor((height * scale) / 2),
  }
}

/** Detect a non-fragmented movie box before the first top-level media data box. */
export function hasMp4FastStart(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const nextBox = (offset: number, end: number) => {
    if (offset + 8 > end) return
    const type = view.getUint32(offset + 4)
    let size = view.getUint32(offset)
    let header = 8
    if (size === 1) {
      if (offset + 16 > end) return
      size = Number(view.getBigUint64(offset + 8))
      header = 16
    }
    if (size === 0) size = end - offset
    if (!Number.isSafeInteger(size) || size < header || offset + size > end) return
    return { type, start: offset + header, end: offset + size }
  }

  for (let offset = 0; offset + 8 <= bytes.length; ) {
    const box = nextBox(offset, bytes.length)
    if (!box || box.type === 0x6d646174 || box.type === 0x6d6f6f66) return false // mdat, moof
    if (box.type === 0x6d6f6f76) {
      // moov
      let movieHeader = false
      let track = false
      for (let childOffset = box.start; childOffset < box.end; ) {
        const child = nextBox(childOffset, box.end)
        if (!child || child.type === 0x6d766578) return false // mvex
        movieHeader ||= child.type === 0x6d766864 // mvhd
        track ||= child.type === 0x7472616b // trak
        childOffset = child.end
      }
      return movieHeader && track
    }
    offset = box.end
  }
  return false
}
