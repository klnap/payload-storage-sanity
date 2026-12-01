export const DEFAULT_VIDEO_RATIO = 16 / 9

function object(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
}

function dimensions(record: Record<string, unknown> | undefined) {
  const { width, height } = record ?? {}
  if (
    typeof width === 'number' &&
    Number.isFinite(width) &&
    width > 0 &&
    typeof height === 'number' &&
    Number.isFinite(height) &&
    height > 0
  ) {
    return { width, height }
  }
}

export function resolveVideoDimensions(doc: Record<string, unknown> | null | undefined) {
  const metadata = object(doc?.metadata)
  const asset = object(object(doc?.sanity)?.asset)
  const posterAsset = object(object(object(doc?.poster)?.sanity)?.asset)
  const known =
    dimensions(doc ?? undefined) ??
    dimensions(metadata) ??
    dimensions(object(object(asset?.metadata)?.dimensions)) ??
    dimensions(object(object(posterAsset?.metadata)?.dimensions))
  if (known) return known

  const posterId = posterAsset?._id
  if (typeof posterId !== 'string') return
  const size = /^image-[\da-f]+-(\d+)x(\d+)-[a-z0-9]+$/i.exec(posterId)
  if (size) return dimensions({ width: Number(size[1]), height: Number(size[2]) })
}
