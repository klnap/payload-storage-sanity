'use client'

import { useForm, useWatchForm } from '@payloadcms/ui'
import { useLayoutEffect, useRef } from 'react'
import { POSTER_DRAFT_FIELD, VIDEO_UPLOAD_MEASUREMENT_FIELD } from '@/core/contracts'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { isMediaCancellation, mediaErrorText } from '@/core/processing/error'
import { useMediaTranslation } from '../../useMediaTranslation'
import type { MediaPreparation } from './preparationContract'

type PrepareMedia = (file: unknown, hasPosterDraft: boolean) => Promise<MediaPreparation>

type Form = ReturnType<typeof useForm>

export function MediaSavePreparation({ prepare }: { prepare: PrepareMedia }) {
  const mt = useMediaTranslation()
  const form = useForm()
  // Follow changes to the form context, including a reset or locale change.
  useWatchForm()
  const committed = useRef({ prepare, mt })
  useLayoutEffect(() => {
    committed.current = { prepare, mt }
  }, [prepare, mt])
  useLayoutEffect(
    () =>
      bindMediaPreparation(
        form,
        (...args) => committed.current.prepare(...args),
        (...args) => committed.current.mt(...args)
      ),
    [form]
  )
  return null
}

export function bindMediaPreparation(
  form: Pick<Form, 'createFormData' | 'getData'>,
  prepare: PrepareMedia,
  mt: ReturnType<typeof useMediaTranslation>
): () => void {
  let serialize = form.createFormData
  let active = true
  const preparedSerializer = withPreparedMedia(
    (...args) => {
      if (!active) throw new DOMException(mt(K.uploadProcessingCancelled), 'AbortError')
      return serialize(...args)
    },
    () => form.getData(),
    prepare,
    mt
  )
  const get = () => preparedSerializer

  // Payload assigns its serializer during render. Save can read it before child
  // layout effects run, so keep preparation installed while the delegate changes.
  Object.defineProperty(form, 'createFormData', {
    configurable: true,
    enumerable: true,
    get,
    set(next: Form['createFormData']) {
      if (next !== preparedSerializer) serialize = next
    },
  })
  return () => {
    active = false
    if (Object.getOwnPropertyDescriptor(form, 'createFormData')?.get === get) {
      Object.defineProperty(form, 'createFormData', {
        configurable: true,
        enumerable: true,
        writable: true,
        value: serialize,
      })
    }
  }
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
