'use client'

import {
  toast,
  useDocumentInfo,
  useField,
  useForm,
  useFormModified,
  useUploadEdits,
} from '@payloadcms/ui'
import type { UploadEdits } from 'payload'
import { useEffect, useRef, useState } from 'react'
import type { SanityMediaDocument } from '@/assets/document'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { mediaErrorText } from '@/core/processing/error'
import { getSanityAssetId } from '@/sanity/assets'
import { useMediaTranslation } from '../../useMediaTranslation'
import { resolveCropRect } from '../preview/ImageAssetPreview'
import type { PendingImageCrop } from '../save/preparationContract'
import type { EditorChanges } from './editorChanges'
import { planImageEdit } from './imageEditPlan'
import { isPendingCropCurrent } from './pendingImageCrop'

type Size = { width: number; height: number }

/**
 * One image edit session: the crop Apply Changes recorded, what the preview shows for it, and the
 * handler that records the next edit. Save executes the recorded crop elsewhere.
 */
export function useImageEditSession({
  closeEditor,
  editorSource,
  selectedFile,
}: {
  closeEditor: () => void
  editorSource: string | undefined
  selectedFile: File | undefined
}) {
  const { data } = useDocumentInfo()
  const mt = useMediaTranslation()
  const { setModified } = useForm()
  const formModified = useFormModified()
  const { uploadEdits, resetUploadEdits, updateUploadEdits } = useUploadEdits()
  const focalX = useField<number>({ path: 'focalX' })
  const focalY = useField<number>({ path: 'focalY' })
  const [cropEditorFocal, setCropEditorFocal] = useState<{ x: number; y: number }>()
  const [localCropSource, setLocalCropSource] = useState<{ file: File } & Size>()
  const [stagedCrop, setStagedCrop] = useState<PendingImageCrop>()
  const processingAbort = useRef<AbortController | undefined>(undefined)
  const editorSize = useRef<({ src: string } & Size) | undefined>(undefined)
  const savedEdits = useRef(JSON.stringify(uploadEdits ?? {}))

  useEffect(() => {
    if (!formModified) savedEdits.current = JSON.stringify(uploadEdits ?? {})
  }, [formModified, uploadEdits])

  const sourceAssetId = getSanityAssetId(data as SanityMediaDocument)
  const editedSource = selectedFile ?? sourceAssetId
  const activeStagedCrop =
    stagedCrop?.source === editedSource && stagedCrop?.updatedAt === data?.updatedAt
      ? stagedCrop?.upload
      : undefined
  const pendingCrop =
    stagedCrop &&
    !stagedCrop.upload &&
    isPendingCropCurrent(stagedCrop, editedSource, data?.updatedAt)
      ? stagedCrop
      : undefined
  const currentCrop = useRef(pendingCrop)
  currentCrop.current = pendingCrop
  const visibleStagedCrop = activeStagedCrop || pendingCrop ? stagedCrop : undefined

  // A draft crop belongs to the asset it was drawn on; a replaced asset discards it.
  const draftSourceAssetId = (uploadEdits as (UploadEdits & { sourceAssetId?: string }) | undefined)
    ?.sourceAssetId
  useEffect(() => {
    if (draftSourceAssetId && draftSourceAssetId !== sourceAssetId && !formModified) {
      resetUploadEdits()
      setCropEditorFocal(undefined)
    }
  }, [draftSourceAssetId, sourceAssetId, formModified, resetUploadEdits])

  const measured = editorSize.current
  const savedWidth =
    measured && measured.src === editorSource
      ? measured.width
      : typeof data?.width === 'number'
        ? data.width
        : undefined
  const savedHeight =
    measured && measured.src === editorSource
      ? measured.height
      : typeof data?.height === 'number'
        ? data.height
        : undefined
  const localCropMatches = Boolean(localCropSource && localCropSource.file === selectedFile)
  const sourceWidth = selectedFile
    ? localCropMatches
      ? localCropSource?.width
      : undefined
    : savedWidth
  const sourceHeight = selectedFile
    ? localCropMatches
      ? localCropSource?.height
      : undefined
    : savedHeight
  const hasPendingEdits = formModified && JSON.stringify(uploadEdits ?? {}) !== savedEdits.current
  const cropRect =
    pendingCrop && sourceWidth && sourceHeight
      ? resolveCropRect(pendingCrop.crop, sourceWidth, sourceHeight)
      : hasPendingEdits &&
          (selectedFile ? localCropMatches : draftSourceAssetId === sourceAssetId) &&
          sourceWidth &&
          sourceHeight
        ? resolveCropRect(uploadEdits?.crop, sourceWidth, sourceHeight)
        : undefined
  const previewCrop =
    cropRect && sourceWidth && sourceHeight ? { ...cropRect, sourceWidth, sourceHeight } : undefined

  const applyEdits = (edits: UploadEdits, changes: EditorChanges) => {
    // Do not allow a second Apply (including a focal-only/reset edit) to mutate
    // form state while a previous physical crop is still being prepared.
    if (processingAbort.current) return
    const plan = planImageEdit({
      edits,
      changes,
      selectedFile,
      editedSource,
      updatedAt: data?.updatedAt,
      stagedCrop: visibleStagedCrop,
      hasPreviewCrop: Boolean(previewCrop),
      editorDimensions: editorSize.current,
      editorSource,
      savedWidth,
      savedHeight,
    })
    const finish = (point: { x: number; y: number }) => {
      focalX.setValue(point.x)
      focalY.setValue(point.y)
      setModified(true)
      closeEditor()
    }
    switch (plan.type) {
      case 'ignore':
        return
      case 'error':
        toast.error(mt(plan.key))
        return
      case 'crop-error':
        toast.error(mediaErrorText(mt, plan.cause, K.uploadInvalidCrop))
        return
      case 'focal':
        if (plan.stagedCrop) setStagedCrop({ ...plan.stagedCrop, point: plan.focal })
        if (plan.draftEdits) {
          setCropEditorFocal(plan.focal)
          updateUploadEdits({ ...uploadEdits, focalPoint: plan.mapped })
        }
        finish(plan.mapped)
        return
      case 'clear-crop':
        resetUploadEdits()
        setStagedCrop(undefined)
        setCropEditorFocal(undefined)
        setLocalCropSource(undefined)
        finish(plan.focal)
        return
      case 'stage-crop':
        resetUploadEdits()
        setStagedCrop(plan.stagedCrop)
        setLocalCropSource(plan.localCropSource)
        finish(plan.point)
        return
    }
  }

  return {
    activeStagedCrop,
    applyEdits,
    editedSource,
    /** What the editor opens with: the staged or draft crop, else the saved focal point. */
    initialCrop: visibleStagedCrop?.crop ?? uploadEdits?.crop ?? undefined,
    initialFocalPoint: visibleStagedCrop?.point ??
      (previewCrop ? cropEditorFocal : undefined) ??
      uploadEdits?.focalPoint ?? {
        x: typeof focalX.value === 'number' ? focalX.value : (data?.focalX ?? 50),
        y: typeof focalY.value === 'number' ? focalY.value : (data?.focalY ?? 50),
      },
    pendingCrop,
    isCurrentCrop: (crop: PendingImageCrop) => currentCrop.current === crop,
    previewCrop,
    processingAbort,
    rememberEditorSize: (size: { src: string } & Size) => {
      editorSize.current = size
    },
    setStagedCrop,
    sourceAssetId,
    sourceHeight,
    sourceWidth,
    stagedCrop,
  }
}
