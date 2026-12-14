import type { DiscardedTrack } from 'mediabunny'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'

export type VideoOperation = 'optimize' | 'crop' | 'remove-audio' | 'crop-and-remove-audio'

type ExposedTrack = { id: number; type: string }
export type ContainerTrack = { id: number; kind: string; timecodeIds: number[] }

export function videoOperation(crop: unknown, removeAudio: boolean): VideoOperation {
  if (crop) return removeAudio ? 'crop-and-remove-audio' : 'crop'
  return removeAudio ? 'remove-audio' : 'optimize'
}

export function inspectTrackPreservation(
  operation: VideoOperation,
  container: readonly ContainerTrack[] | undefined,
  exposed: readonly ExposedTrack[]
) {
  if (!container) throw new MediaError(K.videoTrackInventoryUnavailable)
  const byID = new Map(container.map((track) => [track.id, track]))
  // InputTrack.id is Mediabunny's enumeration index, not the container ID.
  // Match its audio/video sequence to the container and use raw IDs for references.
  const mediaTracks = container.filter(({ kind }) => kind === 'vide' || kind === 'soun')
  if (
    byID.size !== container.length ||
    mediaTracks.length !== exposed.length ||
    exposed.some(
      ({ type }, index) => mediaTracks[index]?.kind !== (type === 'video' ? 'vide' : 'soun')
    )
  ) {
    throw new MediaError(K.videoProcessingTracks)
  }

  const videos = mediaTracks.filter(({ kind }) => kind === 'vide')
  const omitted = container.filter(({ kind }) => kind !== 'vide' && kind !== 'soun')
  const linkedTimecode = (track: ContainerTrack) => isLinkedTimecodeTrack(track, videos)

  // Verified silent files already satisfy audio removal. Keeping their original
  // bytes keeps all auxiliary data, even when MP4 conversion would omit it.
  if (
    operation === 'remove-audio' &&
    videos.length &&
    mediaTracks.length === videos.length &&
    omitted.every(linkedTimecode)
  ) {
    return { omittedTimecode: false }
  }

  if (videos.length !== 1) throw new MediaError(K.videoCropTrackCount)
  return validateOmittedTracks(operation, omitted, linkedTimecode)
}

export function isLinkedTimecodeTrack(track: ContainerTrack, owners: readonly ContainerTrack[]) {
  return (
    track.kind === 'tmcd' &&
    owners.some((owner) => owner.kind === 'vide' && owner.timecodeIds.includes(track.id))
  )
}

export function validateOmittedTracks<T>(
  operation: VideoOperation,
  omitted: readonly T[],
  linkedTimecode: (track: T) => boolean
) {
  const explicitCrop = operation === 'crop' || operation === 'crop-and-remove-audio'
  if (omitted.some((track) => !explicitCrop || !linkedTimecode(track)))
    throw new MediaError(K.videoProcessingTracks)
  return { omittedTimecode: omitted.length > 0 }
}

export function assertConversionPreservesTracks(
  exposed: readonly ExposedTrack[],
  conversion: {
    isValid: boolean
    utilizedTracks: readonly ExposedTrack[]
    discardedTracks: readonly Pick<DiscardedTrack, 'track' | 'reason'>[]
  },
  keepAudio: boolean
) {
  const used = new Set(conversion.utilizedTracks.map(({ id }) => id))
  for (const { track, reason } of conversion.discardedTracks) {
    if (!keepAudio && track.isAudioTrack() && reason === 'discarded_by_user') continue
    if (reason === 'undecodable_source_codec' || reason === 'unknown_source_codec')
      throw new MediaError(K.videoProcessingDecoder)
    if (reason === 'no_encodable_target_codec') throw new MediaError(K.videoProcessingEncoder)
    if (reason === 'cannot_copy') throw new MediaError(K.videoCropUnsupportedConversion)
    throw new MediaError(K.videoProcessingTracks)
  }
  if (!conversion.isValid) throw new MediaError(K.videoCropUnsupportedConversion)
  if (exposed.some(({ id, type }) => used.has(id) !== (keepAudio || type !== 'audio'))) {
    throw new MediaError(K.videoProcessingTracks)
  }
}

// The caller has either inspected the source or received a specific unsupported-format result.
export function originalVideoOnOptimizationFailure(
  operation: VideoOperation,
  error: unknown,
  original: { size: number; limit: number } | undefined
) {
  if (!original || operation !== 'optimize') return
  const optionalFailure =
    error instanceof MediaError
      ? optionalFailures.has(error.key)
      : error instanceof DOMException && error.name === 'NotSupportedError'
  if (!optionalFailure) return
  return original.size > original.limit
    ? { status: 'oversized' as const }
    : { status: 'original' as const, size: original.size }
}

const optionalFailures = new Set<MediaError['key']>([
  K.videoSourceUnsupported,
  K.videoCropWorkerUnavailable,
  K.videoTrackInventoryUnavailable,
  K.videoProcessingTracks,
  K.videoProcessingColor,
  K.videoProcessingCodec,
  K.videoProcessingDecoder,
  K.videoProcessingEncoder,
  K.videoProcessingAudio,
  K.videoProcessingNoSavings,
  K.videoProcessingSize,
  K.videoCropTrackCount,
  K.videoCropDurationLimit,
  K.videoCropSourceFileLimit,
  K.videoCropSourcePixelLimit,
  K.videoCropUnsupportedConversion,
  K.videoProcessingAnalysisLimit,
  K.videoCropEmptyOutput,
  K.videoCropInvalidTracks,
  K.videoCropOutputDimensions,
  K.videoCropOutputDuration,
  K.videoProcessingFailed,
])
