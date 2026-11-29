export type LocalPosterPreview = { assetId: string; url: string }

export function resolvePosterPreviewUrl(
  assetId: string | null,
  localPreview: LocalPosterPreview | undefined,
  persistedUrl?: string
): string | undefined {
  if (assetId && localPreview?.assetId === assetId) return localPreview.url
  return persistedUrl
}
