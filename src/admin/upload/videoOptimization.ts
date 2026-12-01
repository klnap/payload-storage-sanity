import {
  type ResolvedVideoOptimization,
  VIDEO_BITRATE_REFERENCE,
} from '@/core/config/assetOptimization'

import type { SANITY_STORAGE_I18N_KEYS } from '@/core/i18n'

type I18nKey = (typeof SANITY_STORAGE_I18N_KEYS)[keyof typeof SANITY_STORAGE_I18N_KEYS]

export class VideoProcessingError extends Error {
  constructor(
    readonly key: I18nKey,
    readonly vars?: Record<string, string>
  ) {
    super(key)
  }
}

type Policy = Exclude<ResolvedVideoOptimization, false>
type Dimensions = { width: number; height: number }

export function videoOutputDimensions({ width, height }: Dimensions, policy?: Policy): Dimensions {
  const scale = policy
    ? Math.min(
        1,
        policy.maxLongEdge / Math.max(width, height),
        policy.maxShortEdge / Math.min(width, height)
      )
    : 1
  // AVC 4:2:0 encoders generally require even dimensions. Round inward.
  return {
    width: 2 * Math.floor((width * scale + 1e-8) / 2),
    height: 2 * Math.floor((height * scale + 1e-8) / 2),
  }
}

function targetVideoBitrate(policy: Policy, dimensions: Dimensions, fps: number) {
  const { bitrate } = policy
  if (typeof bitrate === 'number') return bitrate
  const { pixels: referencePixels, at30, at60 } = VIDEO_BITRATE_REFERENCE
  const pixels = (dimensions.width * dimensions.height) / referencePixels
  const base = fps <= 30 ? at30 * Math.max(0.5, fps / 30) : at30 + (at60 - at30) * ((fps - 30) / 30)
  return Math.max(1, Math.round(base * pixels))
}

export function planVideoProcessing({
  policy,
  dimensions,
  videoCompatible,
  audioCompatible,
  hasAudio,
  fastStart,
  crop,
  averageFps,
  peakFps,
  limitedFps,
  sourceBitrate,
}: {
  policy?: Policy
  dimensions: Dimensions
  videoCompatible: boolean
  audioCompatible: boolean
  hasAudio: boolean
  fastStart: boolean
  crop: boolean
  averageFps: number
  peakFps: number
  limitedFps?: number
  sourceBitrate: number
}) {
  const output = videoOutputDimensions(dimensions, policy)
  const resize = Boolean(
    policy &&
      (Math.max(dimensions.width, dimensions.height) > policy.maxLongEdge ||
        Math.min(dimensions.width, dimensions.height) > policy.maxShortEdge)
  )
  const cap = policy && peakFps > policy.maxFrameRate * 1.001 ? policy.maxFrameRate : undefined
  const fps = cap === undefined ? averageFps : (limitedFps ?? Math.min(averageFps, cap))
  const bitrate = policy
    ? targetVideoBitrate(policy, output, fps)
    : Math.max(1_000_000, output.width * output.height * 2)
  const requiredVideoChange = crop || !videoCompatible || resize || cap !== undefined
  const transcode = requiredVideoChange || Boolean(policy && sourceBitrate > bitrate)
  const removeAudio = policy?.removeAudio ?? false
  // Preserve the source's measured bits per pixel per frame as an upper bound
  // when reducing geometry or cadence for a stream already in the target codec.
  const sourceBudget =
    sourceBitrate > 0
      ? sourceBitrate *
        (policy && videoCompatible
          ? Math.min(1, (output.width * output.height) / (dimensions.width * dimensions.height)) *
            (averageFps > 0 ? Math.min(1, fps / averageFps) : 1)
          : 1)
      : bitrate
  return {
    mode: transcode
      ? 'transcode'
      : fastStart && audioCompatible && !(hasAudio && removeAudio)
        ? 'original'
        : 'remux',
    dimensions: transcode ? output : dimensions,
    bitrate: Math.max(1, Math.round(Math.min(bitrate, sourceBudget))),
    cap,
    removeAudio,
    rejectGrowth: transcode && !crop && videoCompatible && (audioCompatible || removeAudio),
  } as const
}

/** Drop frames without synthesizing frames or changing their presentation times. */
export function createFrameRateLimiter(rate: number, timeResolution: number) {
  const interval = 1 / rate
  const tolerance = Math.min(1 / timeResolution, interval / 1000)
  let previous = -Infinity
  return (timestamp: number) => {
    if (timestamp - previous < interval - tolerance) return false
    previous = timestamp
    return true
  }
}
