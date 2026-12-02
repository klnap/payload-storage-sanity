const presets = {
  small: { width: 150, height: 150 },
  medium: { width: 320, height: 320 },
  large: { width: 1600, height: 1000, tallCover: true },
} as const

type PreviewDimensions = { width: number; height: number }
export type PreviewSize = keyof typeof presets | PreviewDimensions
export type ResolvedPreviewSize = PreviewDimensions & { tallCover?: true }

export function resolvePreviewSize(
  configured: unknown,
  path: string,
  fallback: ResolvedPreviewSize = presets.small
): ResolvedPreviewSize {
  if (configured === undefined) return fallback
  if (typeof configured === 'string' && Object.hasOwn(presets, configured)) {
    return presets[configured as keyof typeof presets]
  }
  if (
    configured &&
    typeof configured === 'object' &&
    'width' in configured &&
    'height' in configured
  ) {
    const { width, height } = configured
    if (
      typeof width === 'number' &&
      Number.isSafeInteger(width) &&
      width > 0 &&
      typeof height === 'number' &&
      Number.isSafeInteger(height) &&
      height > 0
    )
      return { width, height }
  }
  throw new Error(
    `payload-storage-sanity: ${path} must be small, medium, large, or dimensions with positive integer width and height in pixels.`
  )
}
