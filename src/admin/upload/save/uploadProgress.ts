import { toast } from '@payloadcms/ui'
import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import { MEDIA_UPLOAD_TOAST_ID } from '../isAssetUploadBusy'
import type { SendExternalAssetFile } from './externalAssetUpload'

export function createUploadProgressSender(t: SanityStorageTranslateFn): SendExternalAssetFile {
  return (endpoint, { body, headers }) =>
    new Promise((resolve, reject) => {
      const url = new URL(endpoint, window.location.href)
      const xhr = new XMLHttpRequest()
      const submitting = t('general:submitting')
      const uploading = sanityStorageTranslate(t, K.uploadBusy)
      let progressToastId: string | number | undefined
      let lastPercent = -1

      const reportProgress = (percent: number) => {
        if (percent <= lastPercent) return
        const activeToast = toast
          .getToasts()
          .findLast(
            (item) =>
              'type' in item &&
              item.type === 'loading' &&
              (item.id === progressToastId ||
                item.id === MEDIA_UPLOAD_TOAST_ID ||
                (item.promise && (item.title === submitting || item.title === uploading)))
          )
        if (!activeToast) return
        lastPercent = percent
        progressToastId = activeToast.id
        toast.loading(sanityStorageTranslate(t, K.uploadProgress, { percent: String(percent) }), {
          id: progressToastId,
        })
      }

      // Register before open() so upload progress is available across browsers.
      xhr.upload.onprogress = ({ loaded }) => {
        if (body.size > 0) reportProgress(Math.min(100, Math.floor((loaded / body.size) * 100)))
      }
      xhr.upload.onloadstart = () => reportProgress(0)
      xhr.upload.onload = () => reportProgress(100)
      xhr.open('POST', url.href)
      xhr.responseType = 'json'
      for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
      const fail = () => reject(new Error('The upload request did not complete.'))
      xhr.onerror = fail
      xhr.onabort = fail
      xhr.ontimeout = fail
      xhr.onload = () => {
        // XHR follows redirects. Only accept a receipt returned by the configured URL.
        if (xhr.responseURL !== url.href) {
          reject(new Error('The upload endpoint returned an unexpected response URL.'))
          return
        }
        const ok = xhr.status >= 200 && xhr.status < 300
        if (ok && progressToastId !== undefined) {
          toast.loading(sanityStorageTranslate(t, K.uploadSaving), { id: progressToastId })
        }
        resolve({ ok, status: xhr.status, json: async () => xhr.response as unknown })
      }
      xhr.send(body)
    })
}
