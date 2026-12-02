export const POSTER_DRAFT_FIELD = 'sanityStoragePosterDraft'
export const MAX_POSTER_DRAFT_BYTES = 10 * 1024 * 1024

export type PosterDraft = {
  jpeg: string
  timestamp: number
} & ({ sourceAssetId: string } | { fileSize: number; sourceHash: string })
