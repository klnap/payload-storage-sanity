'use client'

import { useDocumentInfo, useForm, useFormProcessing, useWatchForm } from '@payloadcms/ui'
import { useLayoutEffect, useRef } from 'react'
import {
  POSTER_DRAFT_FIELD,
  type PosterDraft,
  VIDEO_UPLOAD_MEASUREMENT_FIELD,
  type VideoUploadMeasurement,
} from '@/core/contracts'

import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { mediaErrorText } from '../../mediaError'
import { useMediaTranslation } from '../../useMediaTranslation'

export function MediaSavePreparation({
  prepare,
}: {
  prepare: (
    file: unknown,
    hasPosterDraft: boolean
  ) => Promise<
    | {
        file?: File
        point?: { x: number; y: number }
        poster?: PosterDraft
        measurement?: VideoUploadMeasurement
      }
    | undefined
  >
}) {
  const mt = useMediaTranslation()
  const form = useForm()
  const processing = useFormProcessing()
  const { setUploadStatus } = useDocumentInfo()
  const ownsUploadStatus = useRef(false)

  useLayoutEffect(() => {
    if (!processing || !setUploadStatus) return
    return () => {
      if (ownsUploadStatus.current) {
        ownsUploadStatus.current = false
        setUploadStatus('idle')
      }
    }
  }, [processing, setUploadStatus])

  // Payload refreshes createFormData when its form renders. Follow those renders so
  // Save, Publish and Save Draft all keep using the native submission and transports.
  useWatchForm()
  useLayoutEffect(() => {
    const createFormData = form.createFormData
    const withMediaPreparation: typeof createFormData = async (overrides, options) => {
      const data = options?.data ?? form.getData()
      const posterDraft =
        options?.mergeOverrideData === false ||
        (overrides && Object.hasOwn(overrides, POSTER_DRAFT_FIELD))
          ? overrides?.[POSTER_DRAFT_FIELD]
          : data[POSTER_DRAFT_FIELD]
      const prepared = await prepare(data.file, Boolean(posterDraft)).catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          throw new DOMException(mt(K.uploadProcessingCancelled), 'AbortError')
        }
        throw new Error(mediaErrorText(mt, error, K.videoCropWorkerFailed), { cause: error })
      })
      if (!prepared) return createFormData(overrides, options)
      const { file, point, poster, measurement } = prepared
      if (file && setUploadStatus) {
        // The cropped file only exists in the submit override, outside Payload's file field.
        ownsUploadStatus.current = true
        setUploadStatus('uploading')
      }
      return createFormData(
        {
          ...overrides,
          ...(point && { focalX: point.x, focalY: point.y }),
          ...(poster && { [POSTER_DRAFT_FIELD]: poster }),
          ...(measurement && { [VIDEO_UPLOAD_MEASUREMENT_FIELD]: measurement }),
        },
        { ...options, data: file ? { ...data, file } : data }
      )
    }
    form.createFormData = withMediaPreparation
    return () => {
      if (form.createFormData === withMediaPreparation) form.createFormData = createFormData
    }
  })
  return null
}
