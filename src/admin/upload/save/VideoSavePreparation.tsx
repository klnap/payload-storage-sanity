'use client'

import { useForm, useWatchForm } from '@payloadcms/ui'
import { useLayoutEffect } from 'react'
import {
  POSTER_DRAFT_FIELD,
  type PosterDraft,
  VIDEO_UPLOAD_MEASUREMENT_FIELD,
  type VideoUploadMeasurement,
} from '@/core/contracts'

export function VideoSavePreparation({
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
  const form = useForm()
  // Payload refreshes createFormData when its form renders. Follow those renders so
  // Save, Publish and Save Draft all keep using the native submission and transports.
  useWatchForm()
  useLayoutEffect(() => {
    const createFormData = form.createFormData
    const withVideoPreparation: typeof createFormData = async (overrides, options) => {
      const data = options?.data ?? form.getData()
      const prepared = await prepare(
        data.file,
        Boolean(overrides?.[POSTER_DRAFT_FIELD] ?? data[POSTER_DRAFT_FIELD])
      )
      if (!prepared) return createFormData(overrides, options)
      const { file, point, poster, measurement } = prepared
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
    form.createFormData = withVideoPreparation
    return () => {
      if (form.createFormData === withVideoPreparation) form.createFormData = createFormData
    }
  })
  return null
}
