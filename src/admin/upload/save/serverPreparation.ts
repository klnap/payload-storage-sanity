import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type { NativeOperation } from '@/core/processing/nativeContract'
import type { PreparedUpload } from '@/core/processing/preparedUpload'
import type { SendExternalAssetFile } from './externalAssetUpload'
import type { nativePreparation } from './nativePreparation'
import type { PendingImageCrop, PendingVideoEdit, PreparationAdapter } from './preparationContract'
import type { PreparationContext } from './preparationRun'
import { planVideoEdit } from './videoEditPlan'

type NativeSource = { assetId: string; filename: string; mimeType: string; size: number }

/** Everything the server engine reads from the editor. Values are read when Save runs. */
export type ServerPreparationEnv = {
  /** The native processing client. Tests replace it; the editor passes the real one. */
  prepareNative: typeof nativePreparation
  apiRoute: string
  collection: string
  documentId: string | number | null | undefined
  transport: { endpoint: string; protocolVersion: number; ticketPath: `/${string}` } | undefined
  sendFile: SendExternalAssetFile
  selectedFile: File | undefined
  isSelected(file: File): boolean
  /** The stored Sanity asset, used when no local file is selected. */
  storedSource: NativeSource | undefined
  /** Audio removal is configured for video. */
  removeAudio: boolean
  video: {
    activeSource: string | undefined
    isActiveSource(source: string | undefined): boolean
    savePosterWithDocument: boolean
    hasStoredPoster: boolean
    currentPosterTimestamp: number
  }
  rememberStagedCrop(pending: PendingImageCrop, upload: PreparedUpload): void
  warnTimecodeOmitted(): void
}

/** Prepares media with Sharp and FFmpeg on the server, through the native processing endpoint. */
export function createServerPreparation(env: ServerPreparationEnv): PreparationAdapter {
  return {
    prepare(request, context) {
      switch (request.kind) {
        case 'image-crop':
          return cropImage(env, request.pending, context)
        case 'video-edit':
          return editVideo(env, request.edit, context)
        case 'optimize':
          return optimizeUpload(env, request.media, request.file, request.hasPosterDraft, context)
      }
    },
  }
}

async function native(
  env: ServerPreparationEnv,
  operation: NativeOperation,
  { signal, begin, progress }: PreparationContext,
  explicitSource?: File,
  transferredSource?: PreparedUpload
) {
  const local = explicitSource ?? env.selectedFile
  const source = transferredSource ?? local ?? env.storedSource
  if (!source) throw new MediaError(K.uploadPosterSourceUnavailable)
  const image = (source instanceof File ? source.type : source.mimeType).startsWith('image/')
  begin()
  const result = await env.prepareNative({
    apiRoute: env.apiRoute,
    collection: env.collection,
    documentId: env.documentId,
    operation,
    source,
    transport: env.transport,
    sendFile: env.sendFile,
    signal,
    onProgress: progress,
    allowOriginal: operation.kind === 'optimize' && (image || !env.removeAudio),
  })
  signal.throwIfAborted()
  if (local && !env.isSelected(local)) throw new DOMException('Processing cancelled.', 'AbortError')
  if (result && 'clientUploadContext' in result && result.omittedTimecode) env.warnTimecodeOmitted()
  return result
}

async function cropImage(
  env: ServerPreparationEnv,
  pending: PendingImageCrop,
  context: PreparationContext
) {
  const result = await native(env, { kind: 'crop', rect: pending.rect }, context)
  if (!result || !('clientUploadContext' in result))
    throw new MediaError(K.uploadImageProcessingFailed)
  env.rememberStagedCrop(pending, result)
  return { staged: result }
}

async function optimizeUpload(
  env: ServerPreparationEnv,
  media: 'image' | 'video',
  file: File,
  hasPosterDraft: boolean,
  context: PreparationContext
) {
  const posterFromStart = media === 'video' && env.video.savePosterWithDocument && !hasPosterDraft
  const result = await native(
    env,
    { kind: 'optimize', ...(posterFromStart && { posterTimestamp: 0 }) },
    context,
    file
  )
  return result && 'clientUploadContext' in result ? { staged: result } : undefined
}

async function editVideo(
  env: ServerPreparationEnv,
  edit: PendingVideoEdit,
  context: PreparationContext
) {
  const { video } = env
  const plan = planVideoEdit({
    edit,
    activeSource: video.activeSource,
    savePosterWithDocument: video.savePosterWithDocument,
    hasStoredPoster: video.hasStoredPoster,
    currentPosterTimestamp: video.currentPosterTimestamp,
    removeAudio: Boolean(env.selectedFile && env.removeAudio),
  })
  const { playbackSource, rect, posterTimestamp, removeAudio } = plan
  const unchanged = () => {
    if (!video.isActiveSource(playbackSource)) throw new MediaError(K.uploadPosterSourceChanged)
  }
  let transferredSource: PreparedUpload | undefined
  if (rect || removeAudio) {
    const result = await native(
      env,
      rect
        ? {
            kind: 'crop',
            rect,
            ...(posterTimestamp !== undefined && { posterTimestamp, posterRequired: true }),
          }
        : { kind: 'optimize', posterTimestamp, posterRequired: true },
      context
    )
    unchanged()
    if (result && 'clientUploadContext' in result && (rect || result.preview?.posterURL))
      return { staged: result }
    if (rect) throw new MediaError(K.videoProcessingFailed)
    // The native adapter preserves a source that already has no audio.
    if (result && 'clientUploadContext' in result) transferredSource = result
  }
  if (!edit.frame) throw new MediaError(K.posterPreparationFailed)
  const result = await native(
    env,
    { kind: 'poster', timestamp: edit.frame.timestamp },
    context,
    undefined,
    transferredSource
  )
  unchanged()
  if (result && 'operationId' in result)
    return { staged: result.transfer, poster: { operationId: result.operationId } }
  throw new MediaError(K.posterPreparationFailed)
}
