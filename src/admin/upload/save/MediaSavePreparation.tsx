'use client'

import { useForm, useWatchForm } from '@payloadcms/ui'
import { useLayoutEffect } from 'react'
import {
  POSTER_DRAFT_FIELD,
  type PosterDraft,
  VIDEO_UPLOAD_MEASUREMENT_FIELD,
  type VideoUploadMeasurement,
} from '@/core/contracts'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { isMediaCancellation, mediaErrorText } from '@/core/processing/error'
import type { PreparedUpload } from '@/core/processing/preparedUpload'
import { useMediaTranslation } from '../../useMediaTranslation'

type PrepareMedia = (
  file: unknown,
  hasPosterDraft: boolean
) => Promise<
  | {
      file?: File
      staged?: PreparedUpload
      point?: { x: number; y: number }
      poster?: PosterDraft | { operationId: string }
      measurement?: VideoUploadMeasurement
    }
  | undefined
>

type Form = ReturnType<typeof useForm>

export function MediaSavePreparation({ prepare }: { prepare: PrepareMedia }) {
  const mt = useMediaTranslation()
  const form = useForm()
  // Payload refreshes createFormData when its form renders. Follow those renders so
  // Save, Publish and Save Draft all keep using the native submission and transports.
  useWatchForm()
  useLayoutEffect(() => {
    const createFormData = form.createFormData
    const withMediaPreparation = withPreparedMedia(createFormData, form.getData, prepare, mt)
    form.createFormData = withMediaPreparation
    return () => {
      if (form.createFormData === withMediaPreparation) form.createFormData = createFormData
    }
  })
  return null
}

// Decorate Payload's one serialization path before it picks internal or client upload.
export function withPreparedMedia(
  createFormData: Form['createFormData'],
  getData: Form['getData'],
  prepare: PrepareMedia,
  mt: ReturnType<typeof useMediaTranslation>
): Form['createFormData'] {
  return async (overrides, options) => {
    const data = options?.data ?? getData()
    const posterDraft =
      options?.mergeOverrideData === false ||
      (overrides && Object.hasOwn(overrides, POSTER_DRAFT_FIELD))
        ? overrides?.[POSTER_DRAFT_FIELD]
        : data[POSTER_DRAFT_FIELD]
    const prepared = await prepare(data.file, Boolean(posterDraft)).catch((error: unknown) => {
      if (isMediaCancellation(error)) {
        throw new DOMException(mt(K.uploadProcessingCancelled), 'AbortError')
      }
      throw new Error(mediaErrorText(mt, error, K.videoCropWorkerFailed), { cause: error })
    })
    if (!prepared) return createFormData(overrides, options)
    const { file, point, poster, measurement, staged } = prepared
    const formData = await createFormData(
      {
        ...overrides,
        ...(point && { focalX: point.x, focalY: point.y }),
        ...(poster && { [POSTER_DRAFT_FIELD]: poster }),
        ...(measurement && { [VIDEO_UPLOAD_MEASUREMENT_FIELD]: measurement }),
      },
      { ...options, data: staged ? { ...data, file: undefined } : file ? { ...data, file } : data }
    )
    if (staged) {
      // Use Payload's client-upload reference field; the server verifies signed
      // evidence before the storage hook associates the result with a document.
      formData.set(
        'file',
        JSON.stringify({
          filename: staged.filename,
          mimeType: staged.mimeType,
          size: staged.size,
          clientUploadContext: staged.clientUploadContext,
        })
      )
    }
    return formData
  }
}
