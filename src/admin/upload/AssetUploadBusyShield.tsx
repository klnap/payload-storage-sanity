'use client'

import {
  toast,
  useDocumentInfo,
  useFormFields,
  useFormProcessing,
  useTranslation,
  useUploadEdits,
} from '@payloadcms/ui'
import { useEffect, useLayoutEffect, useRef } from 'react'
import {
  SANITY_STORAGE_I18N_KEYS,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import {
  hasMediaBytesUpload,
  isMediaUploadBusy,
  MEDIA_UPLOAD_TOAST_ID,
  VIDEO_CROP_TOAST_CLASS,
} from './isAssetUploadBusy'

const BUSY_ROOT_CLASS = 'sanity-media-upload-busy'

export function MediaUploadBusyShield() {
  const { t } = useTranslation()
  const processing = useFormProcessing()
  const { collectionSlug, uploadStatus } = useDocumentInfo()
  const { uploadEdits } = useUploadEdits()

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

  const busy = isMediaUploadBusy({
    processing,
    uploadStatus,
    hasBytesUpload,
  })

  const fallbackToastActive = useRef(false)
  const saveToastId = useRef<string | number>(undefined)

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

    const cropToast = toast
      .getToasts()
      .findLast((item) => 'className' in item && item.className === VIDEO_CROP_TOAST_CLASS)
    if (cropToast) {
      if (cropToast.id !== MEDIA_UPLOAD_TOAST_ID) dismissFallback()
      return
    }

    const uploading = sanityStorageTranslate(
      t as SanityStorageTranslateFn,
      SANITY_STORAGE_I18N_KEYS.uploadBusy
    )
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
  }, [busy, processing, t, toastEnabled])

  useEffect(() => {
    return () => {
      if (fallbackToastActive.current) {
        fallbackToastActive.current = false
        toast.dismiss(MEDIA_UPLOAD_TOAST_ID)
      }
    }
  }, [])

  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.document-fields')
    const main = root?.querySelector<HTMLElement>('.document-fields__main')
    if (!root || !main) {
      return
    }
    root.classList.toggle(BUSY_ROOT_CLASS, busy)
    if (busy) {
      main.setAttribute('inert', '')
      main.setAttribute('aria-busy', 'true')
    } else {
      main.removeAttribute('inert')
      main.removeAttribute('aria-busy')
    }
    return () => {
      root.classList.remove(BUSY_ROOT_CLASS)
      main.removeAttribute('inert')
      main.removeAttribute('aria-busy')
    }
  }, [busy])

  useEffect(() => {
    const id = 'sanity-media-upload-busy-style'
    if (document.getElementById(id)) {
      return
    }
    const style = document.createElement('style')
    style.id = id
    style.textContent = `
.${BUSY_ROOT_CLASS} .document-fields__main {
  pointer-events: none;
}
`
    document.head.appendChild(style)
  }, [])

  return null
}
