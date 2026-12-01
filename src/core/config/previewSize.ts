const presets = {
  small: { width: 150, height: 100 },
  medium: { width: 240, height: 160 },
  large: { width: 360, height: 240 },
} as const

export type PreviewDimensions = { width: number; height: number }
export type PreviewSize = keyof typeof presets | PreviewDimensions

export function resolvePreviewSize(
  configured: unknown,
  path: string,
  fallback: PreviewDimensions = presets.small
): PreviewDimensions {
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
