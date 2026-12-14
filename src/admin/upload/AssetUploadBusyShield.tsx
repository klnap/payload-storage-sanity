'use client'

import {
  useDocumentInfo,
  useForm,
  useFormFields,
  useFormProcessing,
  useTranslation,
  useUploadEdits,
} from '@payloadcms/ui'
import { useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { hasMediaBytesUpload, isMediaUploadBusy } from './isAssetUploadBusy'
import { lockPageDuringMediaOperation } from './save/lockPageDuringMediaOperation'
import { isPreparingMedia, subscribeToMediaPreparation } from './save/mediaPreparationStatus'

export function MediaUploadBusyShield() {
  const { t } = useTranslation()
  const { formRef } = useForm()
  const processing = useFormProcessing()
  const { uploadStatus } = useDocumentInfo()
  const { uploadEdits } = useUploadEdits()
  const { fileValue, docWidth, docHeight } = useFormFields(([fields]) => ({
    fileValue: fields?.file?.value,
    docWidth: fields?.width?.value as number | undefined,
    docHeight: fields?.height?.value as number | undefined,
  }))
  const preparingMedia = useSyncExternalStore(
    subscribeToMediaPreparation,
    () => isPreparingMedia(formRef),
    () => false
  )
  // Keep the page locked from the first processing step until Payload finishes the Save, so the
  // short gaps between preparation, upload and finalization never reopen the form.
  const [preparedThisSave, setPreparedThisSave] = useState(false)
  useLayoutEffect(() => {
    if (preparingMedia) setPreparedThisSave(true)
    else if (!processing) setPreparedThisSave(false)
  }, [preparingMedia, processing])
  const busy =
    preparingMedia ||
    (processing && preparedThisSave) ||
    isMediaUploadBusy({
      processing,
      uploadStatus,
      hasBytesUpload: hasMediaBytesUpload({ fileValue, uploadEdits, docWidth, docHeight }),
    })
  const label = t('general:submitting')

  useLayoutEffect(() => {
    if (!busy) return
    return lockPageDuringMediaOperation({ label })
  }, [busy, label])

  return null
}
