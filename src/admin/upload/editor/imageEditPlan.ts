import type { UploadEdits } from 'payload'
import { SANITY_STORAGE_I18N_KEYS as K, type SanityStorageI18nKey } from '@/core/i18n'
import {
  hasPhysicalImageCrop,
  isImageCrop,
  remapFocalPointToCrop,
  resolvePhysicalImageCrop,
} from '../physicalImageCrop'
import type { PendingImageCrop } from '../save/preparationContract'
import type { EditorChanges } from './editorChanges'

type Point = { x: number; y: number }
type LocalCropSource = { file: File; width: number; height: number }

export type ImageEditContext = {
  edits: UploadEdits
  changes: EditorChanges
  selectedFile?: File
  /** The file or stored asset the edit is drawn on. */
  editedSource?: File | string | null
  updatedAt: unknown
  /** The crop shown in the preview that Save has not executed yet. */
  stagedCrop?: PendingImageCrop
  /** A draft crop already shapes the preview through Payload's own edits. */
  hasPreviewCrop: boolean
  /** Natural size reported by the editor for the current source. */
  editorDimensions?: { src: string; width: number; height: number }
  editorSource?: string
  savedWidth?: number
  savedHeight?: number
}

/** What Apply Changes does to the form. The component only carries it out. */
export type ImageEditPlan =
  | { type: 'ignore' }
  | { type: 'error'; key: SanityStorageI18nKey }
  | { type: 'crop-error'; cause: unknown }
  | {
      type: 'focal'
      focal: Point
      mapped: Point
      stagedCrop?: PendingImageCrop
      draftEdits: boolean
    }
  | { type: 'clear-crop'; focal: Point }
  | {
      type: 'stage-crop'
      stagedCrop: PendingImageCrop
      point: Point
      localCropSource?: LocalCropSource
    }

const percentFocal = (value: number | undefined) => (typeof value === 'number' ? value : 50)

function pixelCrop(rect: { left: number; top: number; width: number; height: number }) {
  return { unit: 'px' as const, x: rect.left, y: rect.top, width: rect.width, height: rect.height }
}

export function planImageEdit(context: ImageEditContext): ImageEditPlan {
  const { edits, changes, selectedFile, stagedCrop } = context
  if (edits.crop != null && !isImageCrop(edits.crop)) {
    return { type: 'error', key: K.uploadInvalidCropUnchanged }
  }
  const crop = isImageCrop(edits.crop) ? edits.crop : undefined
  const focal = { x: percentFocal(edits.focalPoint?.x), y: percentFocal(edits.focalPoint?.y) }
  const measured = context.editorDimensions
  const dimensions =
    measured && measured.src === context.editorSource
      ? measured
      : selectedFile
        ? undefined
        : { width: context.savedWidth, height: context.savedHeight }

  if (!changes.crop) {
    if (!changes.focal) return { type: 'ignore' }
    const mapped =
      (stagedCrop || context.hasPreviewCrop) && crop && dimensions?.width && dimensions.height
        ? remapFocalPointToCrop(focal, crop, dimensions.width, dimensions.height)
        : focal
    return {
      type: 'focal',
      focal,
      mapped,
      stagedCrop,
      draftEdits: context.hasPreviewCrop && !stagedCrop,
    }
  }

  if (!hasPhysicalImageCrop(crop)) {
    return { type: 'clear-crop', focal }
  }

  const { width, height } = dimensions ?? {}
  if (!context.editedSource || !width || !height)
    return { type: 'error', key: K.uploadOriginalImageMissing }

  try {
    const rect = resolvePhysicalImageCrop(crop, width, height)
    return {
      type: 'stage-crop',
      stagedCrop: {
        source: context.editedSource,
        updatedAt: context.updatedAt,
        rect,
        crop: { ...crop, unit: crop.unit === 'px' ? 'px' : '%' },
        point: focal,
      },
      point: remapFocalPointToCrop(focal, pixelCrop(rect), width, height),
      localCropSource: selectedFile ? { file: selectedFile, width, height } : undefined,
    }
  } catch (cause) {
    return { type: 'crop-error', cause }
  }
}
