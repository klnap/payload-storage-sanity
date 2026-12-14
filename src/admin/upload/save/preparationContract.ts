import type { UploadEdits } from 'payload'
import type { PosterDraft, VideoUploadMeasurement } from '@/core/contracts'
import { MediaError } from '@/core/processing/error'
import type { ProcessingMode } from '@/core/processing/options'
import type { PreparedUpload } from '@/core/processing/preparedUpload'
import type { ConfirmedPosterFrame, VideoEditorEdits } from '../editor/VideoPosterSelector'
import { type PreparationContext, runPreparation } from './preparationRun'
import type { SavePlan } from './savePlan'
import type { ProgressPhase } from './uploadProgressToast'

/** What Save submits in place of the selected file. Absent means the file is submitted as is. */
export type MediaPreparation =
  | {
      file?: File
      staged?: PreparedUpload
      point?: { x: number; y: number }
      poster?: PosterDraft | { operationId: string }
      measurement?: VideoUploadMeasurement
    }
  | undefined

/** A crop recorded by Apply Changes. Save executes it. */
export type PendingImageCrop = {
  source: File | string
  updatedAt: unknown
  /** Absent until Save has prepared the crop; until then only the draft preview is shown. */
  upload?: PreparedUpload
  rect: { left: number; top: number; width: number; height: number }
  crop: NonNullable<UploadEdits['crop']>
  point: { x: number; y: number }
}

/** A video crop, poster frame and focal point recorded by Apply Changes. */
export type PendingVideoEdit = VideoEditorEdits & {
  source: File | string
  updatedAt: unknown
  frame?: ConfirmedPosterFrame
  focalEdited?: boolean
  revision: number
  point: { x: number; y: number }
}

/**
 * One request per preparation. The same request means the same thing in both engines, and its
 * result has the same shape, so a caller never needs to know which engine ran.
 */
export type PreparationRequest =
  | { kind: 'image-crop'; pending: PendingImageCrop }
  | { kind: 'video-edit'; edit: PendingVideoEdit }
  | { kind: 'optimize'; media: 'image' | 'video'; file: File; hasPosterDraft: boolean }

/**
 * An engine adapter. It implements the request with its own technology and reports only through
 * the context: `begin()` when work actually starts, `progress()` while it runs, and a thrown
 * `MediaError` for a failure. It never touches notifications or cancellation slots.
 */
export type PreparationAdapter = {
  prepare(request: PreparationRequest, context: PreparationContext): Promise<MediaPreparation>
}

type Slot = { current: AbortController | undefined }

export type PreparationRuntime = {
  engines: Record<ProcessingMode, PreparationAdapter>
  slots: { image: Slot; video: Slot }
  track(controller: AbortController): () => void
  progress(fraction?: number, phase?: ProgressPhase): void
}

export type PreparationInput = {
  plan: SavePlan
  submitted: unknown
  stagedUpload: PreparedUpload | undefined
  pendingImageCrop: PendingImageCrop | undefined
  videoEdit: PendingVideoEdit | undefined
  /** The engine that edits an existing or newly selected video. */
  videoEngine: ProcessingMode
  hasPosterDraft: boolean
}

/**
 * Runs a save plan. It is the only caller of the engines: it picks the adapter, owns the single
 * cancellation slot and visible lifecycle of the operation, and returns the prepared result.
 */
export async function executePreparation(
  input: PreparationInput,
  runtime: PreparationRuntime
): Promise<MediaPreparation> {
  const { plan } = input
  const run = (media: 'image' | 'video', engine: ProcessingMode, request: PreparationRequest) =>
    runPreparation({
      slot: runtime.slots[media],
      exclusive: true,
      // The adapter starts the visible operation only when it has work to do.
      eager: false,
      track: runtime.track,
      progress: runtime.progress,
      run: (context) => runtime.engines[engine].prepare(request, context),
    })

  switch (plan.kind) {
    case 'none':
      return undefined
    case 'cancel':
      throw new DOMException('Processing cancelled.', 'AbortError')
    case 'fail':
      throw new MediaError(plan.key)
    case 'reuse-staged':
      return input.stagedUpload && { staged: input.stagedUpload }
    case 'image-crop':
      return input.pendingImageCrop
        ? run('image', plan.engine, { kind: 'image-crop', pending: input.pendingImageCrop })
        : undefined
    case 'video-edit':
      return input.videoEdit
        ? run('video', input.videoEngine, { kind: 'video-edit', edit: input.videoEdit })
        : undefined
    case 'optimize':
      return input.submitted instanceof File
        ? run(plan.media, plan.engine, {
            kind: 'optimize',
            media: plan.media,
            file: input.submitted,
            hasPosterDraft: input.hasPosterDraft,
          })
        : undefined
  }
}
