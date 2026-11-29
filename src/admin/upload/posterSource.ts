export type PendingPoster = {
  blob: Blob
  timestamp: number
  sourceUrl?: string
  sourceAssetId?: string
  sourceFile?: File
  sourceFileName?: string
  sourceFileSize?: number
  sourceFileLastModified?: number
  priorAssetId?: string
  boundAssetId?: string
}

type CurrentVideoSource = {
  assetId: string | null
  url?: string
  updatedAt?: string | null
  filename?: string | null
  filesize?: number | null
  selectedFile?: File
}

/** Bind a locally selected frame only after that exact File has been persisted. */
export function canBindPosterSource(poster: PendingPoster, current: CurrentVideoSource): boolean {
  const file = poster.sourceFile
  return Boolean(
    file &&
      current.assetId &&
      current.assetId !== poster.priorAssetId &&
      current.filename === poster.sourceFileName &&
      current.filesize === poster.sourceFileSize &&
      (current.selectedFile === undefined || current.selectedFile === file) &&
      file.name === poster.sourceFileName &&
      file.size === poster.sourceFileSize &&
      file.lastModified === poster.sourceFileLastModified
  )
}

/** A poster can be applied only to the asset identity from which its frame was read. */
export function isPosterSourceCurrent(
  poster: PendingPoster | undefined,
  current: CurrentVideoSource
): boolean {
  if (!poster || !current.assetId) return false
  if (poster.sourceFile) {
    return Boolean(
      poster.boundAssetId &&
        poster.boundAssetId === current.assetId &&
        current.filename === poster.sourceFileName &&
        current.filesize === poster.sourceFileSize &&
        (current.selectedFile === undefined || current.selectedFile === poster.sourceFile)
    )
  }
  return Boolean(
    poster.sourceAssetId &&
      poster.sourceAssetId === current.assetId &&
      poster.sourceUrl &&
      poster.sourceUrl === current.url &&
      current.selectedFile === undefined
  )
}
