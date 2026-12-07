import { SANITY_STORAGE_I18N_KEYS as K, type SanityStorageI18nKey } from '@/core/i18n'
import type { ProcessingMode } from '@/core/processing/options'
import { resolveUploadMediaType } from '../assetKind'

export type SavePlan =
  | { kind: 'none' }
  /** A crop already prepared and staged for this exact source. */
  | { kind: 'reuse-staged' }
  | { kind: 'image-crop'; engine: ProcessingMode }
  | { kind: 'video-edit' }
  | { kind: 'server-optimize'; media: 'image' | 'video'; posterFromStart: boolean }
  | { kind: 'browser-image' }
  | { kind: 'browser-video' }
  | { kind: 'cancel' }
  | { kind: 'fail'; key: SanityStorageI18nKey }

export type SavePlanInput = {
  /** Another preparation is still running. */
  busy: boolean
  /** The value Payload is about to submit as the file: a local File or an existing asset. */
  submitted: unknown
  selectedFile: File | undefined
  stagedUploadReady: boolean
  pendingImageCrop: boolean
  pendingVideoEdit: boolean
  /** A crop staged for this source that is no longer current. */
  staleStagedCrop: boolean
  processing: Partial<Record<'image' | 'video', ProcessingMode>> | undefined
  imageOptimization: boolean
  videoOptimization: { removeAudio: boolean } | undefined
  savePosterWithDocument: boolean
  hasPosterDraft: boolean
  /** The native engine cannot take this file: too large or a restricted type. */
  unsupportedByNative(file: File): boolean
}

const failure = (key: SanityStorageI18nKey): SavePlan => ({ kind: 'fail', key })

/**
 * Decides, from the current state alone, what Save must prepare. It is the single place that
 * chooses the engine and the operation; callers only execute the result.
 */
export function planSavePreparation(input: SavePlanInput): SavePlan {
  const { submitted, selectedFile } = input
  const sourceChanged = selectedFile ? submitted !== selectedFile : submitted instanceof File
  if (input.busy) return failure(K.uploadVideoCropBusy)
  if (input.stagedUploadReady) return { kind: 'reuse-staged' }
  if (input.pendingImageCrop) {
    if (sourceChanged) return failure(K.uploadVideoCropSourceChanged)
    if (input.processing?.image === 'server') return { kind: 'image-crop', engine: 'server' }
    if (!selectedFile) return failure(K.uploadVideoCropSourceChanged)
    return { kind: 'image-crop', engine: 'browser' }
  }
  if (input.pendingVideoEdit) {
    if (sourceChanged) return failure(K.uploadVideoCropSourceChanged)
    return { kind: 'video-edit' }
  }
  if (input.staleStagedCrop) return failure(K.uploadVideoCropSourceChanged)
  if (!(submitted instanceof File)) return { kind: 'none' }

  const media = resolveUploadMediaType(submitted)
  if ((media === 'image' || media === 'video') && input.processing?.[media] === 'server') {
    if (media === 'image' ? !input.imageOptimization : !input.videoOptimization) {
      return { kind: 'none' }
    }
    const removeAudio = media === 'video' && Boolean(input.videoOptimization?.removeAudio)
    if (input.unsupportedByNative(submitted)) {
      return removeAudio ? failure(K.videoCropUnsupportedConversion) : { kind: 'none' }
    }
    // A selected poster is bound to the exact original bytes, so best-effort optimization yields.
    if (media === 'video' && input.hasPosterDraft) {
      return removeAudio ? failure(K.uploadPosterSourceChanged) : { kind: 'none' }
    }
    return {
      kind: 'server-optimize',
      media,
      posterFromStart: media === 'video' && input.savePosterWithDocument && !input.hasPosterDraft,
    }
  }
  if (media === 'image')
    return input.imageOptimization ? { kind: 'browser-image' } : { kind: 'none' }
  if (media !== 'video') return { kind: 'none' }
  if (submitted !== selectedFile) {
    return input.videoOptimization ? { kind: 'cancel' } : { kind: 'none' }
  }
  return { kind: 'browser-video' }
}
