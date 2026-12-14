import type {
  ResolvedImageOptimization,
  ResolvedVideoOptimization,
} from '@/core/config/assetOptimization'
import type { PosterDraft } from '@/core/contracts'
import { SANITY_STORAGE_I18N_KEYS as K, type SanityStorageI18nKey } from '@/core/i18n'
import { isMediaCancellation, MediaError } from '@/core/processing/error'
import { captureFirstVideoFrame, captureVideoFrameAt } from '../videoFrame'
import type { PendingImageCrop, PendingVideoEdit, PreparationAdapter } from './preparationContract'
import type { PreparationContext } from './preparationRun'
import { prepareCroppedVideo } from './prepareCroppedVideo'
import type { PreparedResults } from './preparedResults'
import { createPosterDraft, hashVideoFile } from './preparePosterDraft'
import { planVideoEdit } from './videoEditPlan'

const cancelled = () => new DOMException('Processing cancelled.', 'AbortError')

/** Everything the browser engine reads from the editor. Values are read when Save runs. */
export type BrowserPreparationEnv = {
  translate(key: SanityStorageI18nKey, vars?: Record<string, string>): string
  results: PreparedResults
  selectedFile: File | undefined
  isSelected(file: File): boolean
  image: {
    optimization: ResolvedImageOptimization
    maxOutputBytes: number
    storedSource?: { id: string; url: string; filename: string; mimeType: string }
    isCurrentCrop?(pending: PendingImageCrop): boolean
  }
  video: {
    optimization: ResolvedVideoOptimization
    maxOutputBytes: number
    acceptsMP4: boolean
    savePosterWithDocument: boolean
    hasStoredPoster: boolean
    currentPosterTimestamp: number
    /** The focal point the prepared video is saved with. */
    focalPoint: { x: number; y: number }
    measuredDimensions: { width: number; height: number } | undefined
    filename: string | undefined
    activeSource: string | undefined
    isActiveSource(source: string | undefined): boolean
  }
  warnPosterSkipped(file: File): void
  warnTimecodeOmitted(): void
}

/** Prepares media with the browser's own APIs: Canvas for images, Mediabunny for video. */
export function createBrowserPreparation(env: BrowserPreparationEnv): PreparationAdapter {
  return {
    prepare(request, context) {
      switch (request.kind) {
        case 'image-crop':
          return cropImage(env, request.pending, context)
        case 'video-edit':
          return editVideo(env, request.edit, context)
        case 'optimize':
          return request.media === 'image'
            ? optimizeImage(env, request.file, context)
            : optimizeVideo(env, request.file, request.hasPosterDraft, context)
      }
    },
  }
}

async function cropImage(
  env: BrowserPreparationEnv,
  pending: PendingImageCrop,
  { signal, begin }: PreparationContext
) {
  const stored = env.image.storedSource
  const identity = env.selectedFile ?? stored?.id
  if (!identity || identity !== pending.source) throw new MediaError(K.uploadImageChanged)
  const checkSource = () => {
    signal.throwIfAborted()
    if (
      (env.selectedFile && !env.isSelected(env.selectedFile)) ||
      env.image.isCurrentCrop?.(pending) === false
    )
      throw cancelled()
  }
  checkSource()
  const reusable = env.results.crop
  if (reusable?.pending === pending && reusable.source === identity) return { file: reusable.file }
  begin()
  const { prepareImageFile, readStoredImage } = await import('../imageOptimization')
  const source = env.selectedFile ?? (stored && (await readStoredImage(stored, signal)))
  if (!source) throw new MediaError(K.imageSourceUnavailable)
  checkSource()
  const cropped = await prepareImageFile({
    source,
    crop: {
      unit: 'px',
      x: pending.rect.left,
      y: pending.rect.top,
      width: pending.rect.width,
      height: pending.rect.height,
    },
    maxLongEdge: env.image.optimization ? env.image.optimization.maxLongEdge : Infinity,
    quality: env.image.optimization ? env.image.optimization.quality : undefined,
    maxOutputBytes: env.image.maxOutputBytes,
    signal,
  })
  checkSource()
  if (!cropped) throw new MediaError(K.uploadImageProcessingFailed)
  // The crop already includes any resize, so the optimizer must not process it again.
  env.results.crop = { pending, source: identity, file: cropped.file }
  return { file: cropped.file }
}

async function optimizeImage(
  env: BrowserPreparationEnv,
  file: File,
  { signal, begin }: PreparationContext
) {
  const { optimization } = env.image
  if (!optimization) return
  if (!env.isSelected(file)) throw cancelled()
  const cached = env.results.image
  if (cached?.source === file) return cached.file ? { file: cached.file } : undefined
  try {
    const { prepareImageForUpload } = await import('../imageOptimization')
    const result = await prepareImageForUpload({
      source: file,
      maxLongEdge: optimization.maxLongEdge,
      quality: optimization.quality,
      maxOutputBytes: env.image.maxOutputBytes,
      signal,
      translate: env.translate,
      // An image that needs no work must not show a processing state.
      onProcessing: begin,
    })
    signal.throwIfAborted()
    if (!env.isSelected(file)) throw cancelled()
    if (result.status === 'prepared') {
      env.results.image = { source: file, file: result.image.file }
      return result.image
    }
    if (result.status === 'unchanged') env.results.image = { source: file }
    return undefined
  } catch (error) {
    if (isMediaCancellation(error)) throw error
    if (error instanceof MediaError) throw error
    throw new MediaError(K.imageProcessingError, {
      reason: error instanceof Error ? error.message : env.translate(K.uploadImageProcessingFailed),
    })
  }
}

async function optimizeVideo(
  env: BrowserPreparationEnv,
  file: File,
  hasPosterDraft: boolean,
  context: PreparationContext
) {
  const optimized = await transcodeUpload(env, file, hasPosterDraft, context)
  if (optimized || !env.video.savePosterWithDocument) return optimized
  return firstFramePoster(env, file, hasPosterDraft, context)
}

async function transcodeUpload(
  env: BrowserPreparationEnv,
  file: File,
  hasPosterDraft: boolean,
  { signal, begin, progress }: PreparationContext
) {
  const optimization = env.video.optimization || undefined
  if (!optimization) return
  if (!optimization.removeAudio && (hasPosterDraft || !env.video.acceptsMP4)) return
  begin()
  try {
    let result = env.results.video?.source === file ? env.results.video.result : undefined
    if (!result) {
      const { cropVideoFile } = await import('../videoCrop')
      result = await cropVideoFile({
        source: file,
        optimization,
        maxOutputBytes: env.video.maxOutputBytes,
        onProgress: ({ progress: fraction }) => progress(fraction, 'processing'),
        signal,
      })
      signal.throwIfAborted()
      if (!env.isSelected(file)) throw cancelled()
      env.results.video = { source: file, result }
    }
    if (!result.file) return
    if (!env.video.acceptsMP4) throw new MediaError(K.videoOutputMimeRejected)
    const prepared = await prepareCroppedVideo({
      processed: result,
      sourceWidth: result.width,
      sourceHeight: result.height,
      frame: { timestamp: env.video.currentPosterTimestamp },
      point: env.video.focalPoint,
      posterPolicy: hasPosterDraft
        ? 'required'
        : env.video.savePosterWithDocument
          ? 'optional'
          : 'disabled',
      signal,
    })
    if (!env.isSelected(file)) throw cancelled()
    return prepared
  } catch (error) {
    signal.throwIfAborted()
    // A browser without Workers can still submit the original via Payload.
    if (
      !optimization.removeAudio &&
      error instanceof MediaError &&
      error.key === K.videoCropWorkerUnavailable &&
      file.size <= env.video.maxOutputBytes
    )
      return
    throw error
  }
}

async function firstFramePoster(
  env: BrowserPreparationEnv,
  file: File,
  hasPosterDraft: boolean,
  { signal, begin }: PreparationContext
) {
  begin()
  let metadata = env.video.measuredDimensions
  let poster: PosterDraft | undefined
  if (!hasPosterDraft) {
    try {
      const { frame, dimensions } = await captureFirstVideoFrame(file, signal)
      const { draft } = await createPosterDraft(frame, 0, file, signal)
      poster = draft
      metadata = dimensions
    } catch {
      signal.throwIfAborted()
      env.warnPosterSkipped(file)
    }
  }
  const sourceHash =
    poster && 'sourceHash' in poster
      ? poster.sourceHash
      : metadata && file.size <= 64 * 1024 * 1024
        ? await hashVideoFile(file, signal).catch(() => undefined)
        : undefined
  signal.throwIfAborted()
  if (!env.isSelected(file)) throw cancelled()
  return { poster, measurement: metadata && { ...metadata, fileSize: file.size, sourceHash } }
}

async function editVideo(
  env: BrowserPreparationEnv,
  edit: PendingVideoEdit,
  { signal, begin, progress }: PreparationContext
) {
  const { video, selectedFile } = env
  const optimization = video.optimization || undefined
  const plan = planVideoEdit({
    edit,
    activeSource: video.activeSource,
    savePosterWithDocument: video.savePosterWithDocument,
    hasStoredPoster: video.hasStoredPoster,
    currentPosterTimestamp: video.currentPosterTimestamp,
    removeAudio: Boolean(selectedFile && optimization?.removeAudio),
  })
  const { playbackSource, rect, posterTimestamp } = plan
  begin()
  const checkSource = () => {
    signal.throwIfAborted()
    if (!video.isActiveSource(playbackSource)) throw new MediaError(K.uploadPosterSourceChanged)
  }
  if (plan.transform && !video.acceptsMP4) throw new MediaError(K.videoOutputMimeRejected)
  const processed = plan.transform
    ? await (await import('../videoCrop')).cropVideoFile({
        source: selectedFile ?? { url: new URL(playbackSource, window.location.href).href },
        filename: selectedFile?.name || video.filename,
        crop: rect,
        optimization,
        maxOutputBytes: video.maxOutputBytes,
        onProgress: ({ progress: fraction }) => progress(fraction, 'processing'),
        signal,
      })
    : undefined
  checkSource()
  if (!processed?.file) {
    if (rect || !edit.frame) throw new MediaError(K.videoCropMissingResult)
    const blob = await captureVideoFrameAt(
      selectedFile ?? playbackSource,
      edit.frame.timestamp,
      signal
    )
    const { draft } = await createPosterDraft(blob, edit.frame.timestamp, edit.source, signal)
    checkSource()
    return { poster: draft }
  }
  const result = await prepareCroppedVideo({
    processed,
    sourceWidth: edit.sourceWidth,
    sourceHeight: edit.sourceHeight,
    frame: { timestamp: posterTimestamp ?? 0 },
    point: edit.point,
    posterPolicy: posterTimestamp === undefined ? 'disabled' : 'required',
    signal,
  })
  checkSource()
  if (processed.omittedTimecode) env.warnTimecodeOmitted()
  return result
}
