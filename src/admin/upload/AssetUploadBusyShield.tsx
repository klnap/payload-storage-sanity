'use client'

import {
  toast,
  useDocumentInfo,
  useForm,
  useFormFields,
  useFormProcessing,
  useTranslation,
  useUploadEdits,
} from '@payloadcms/ui'
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import {
  SANITY_STORAGE_I18N_KEYS,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import { hasMediaBytesUpload, isMediaUploadBusy, MEDIA_UPLOAD_TOAST_ID } from './isAssetUploadBusy'
import { lockPageDuringMediaOperation } from './save/lockPageDuringMediaOperation'
import { isPreparingMedia, subscribeToMediaPreparation } from './save/mediaPreparationStatus'
import { useInternalUploadProgress } from './save/useInternalUploadProgress'

export function MediaUploadBusyShield() {
  const { t } = useTranslation()
  const { formRef } = useForm()
  const processing = useFormProcessing()
  const { collectionSlug, uploadStatus } = useDocumentInfo()
  const { uploadEdits } = useUploadEdits()
  useInternalUploadProgress(t as SanityStorageTranslateFn)

  const toastEnabled = Boolean(collectionSlug)

  const { fileValue, docWidth, docHeight } = useFormFields(([fields]) => ({
    fileValue: fields?.file?.value,
    docWidth: fields?.width?.value as number | undefined,
    docHeight: fields?.height?.value as number | undefined,
  }))

  const hasBytesUpload = hasMediaBytesUpload({
    fileValue,
    uploadEdits,
    docWidth,
    docHeight,
  })

  const preparingMedia = useSyncExternalStore(
    subscribeToMediaPreparation,
    () => isPreparingMedia(formRef),
    () => false
  )
  const busy =
    !preparingMedia &&
    isMediaUploadBusy({
      processing,
      uploadStatus,
      hasBytesUpload,
    })

  const fallbackToastActive = useRef(false)
  const saveToastId = useRef<string | number>(undefined)

  const uploading = sanityStorageTranslate(
    t as SanityStorageTranslateFn,
    SANITY_STORAGE_I18N_KEYS.uploadBusy
  )

  useLayoutEffect(() => {
    const dismissFallback = () => {
      if (fallbackToastActive.current) {
        fallbackToastActive.current = false
        toast.dismiss(MEDIA_UPLOAD_TOAST_ID)
      }
    }
    if (!toastEnabled || !busy) {
      saveToastId.current = undefined
      dismissFallback()
      return
    }

    if (processing) {
      const submitting = t('general:submitting')
      const saveToast = toast
        .getToasts()
        .findLast(
          (item) =>
            'type' in item &&
            item.type === 'loading' &&
            item.promise &&
            (item.title === submitting || item.id === saveToastId.current)
        )
      if (saveToast) {
        dismissFallback()
        saveToastId.current = saveToast.id
        // Sonner updates the existing toast by ID and keeps Payload's result promise.
        toast.loading(uploading, { id: saveToast.id })
        return
      }
    }

    // Payload skips its progress toast when a new document redirects after saving.
    if (!fallbackToastActive.current) {
      fallbackToastActive.current = true
      toast.loading(uploading, {
        id: MEDIA_UPLOAD_TOAST_ID,
        className: 'pss-upload-progress-toast',
        classNames: { toast: 'payload-toast-item toast-info' },
      })
    }
  }, [busy, processing, t, toastEnabled, uploading])

  useEffect(() => {
    return () => {
      if (fallbackToastActive.current) {
        fallbackToastActive.current = false
        toast.dismiss(MEDIA_UPLOAD_TOAST_ID)
      }
    }
  }, [])

  useLayoutEffect(() => {
    if (!busy) return
    return lockPageDuringMediaOperation({ label: uploading })
  }, [busy, uploading])

  return null
}
