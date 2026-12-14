import type { VideoProcessingResult } from '../videoCrop'

/**
 * The browser engine's prepared results. Each is bound to the exact source it was made from, so
 * a retry after a failed Save reuses it, and any other source or edit never does.
 */
export type PreparedResults = {
  /** An optimized or cropped image. Without `file` the original was judged fine as it is. */
  image: { source: File; file?: File } | undefined
  /** The result of one pending crop request on one source. */
  crop: { pending: object; source: File | string; file: File } | undefined
  video: { source: File; result: VideoProcessingResult } | undefined
}

export function createPreparedResults(): PreparedResults {
  return { image: undefined, crop: undefined, video: undefined }
}

/** Drop optimization results that belong to a file that is no longer the selected one. */
export function discardStaleResults(results: PreparedResults, selected: File | undefined) {
  if (results.video?.source !== selected) results.video = undefined
  if (results.image?.source !== selected) results.image = undefined
}

/** Whether a failed Save can retry the selected file without repeating a transformation. */
export function hasReusableResult(results: PreparedResults, selected: File | undefined) {
  return Boolean(
    selected && (results.video?.source === selected || results.image?.source === selected)
  )
}
