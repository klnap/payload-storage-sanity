import { toast } from '@payloadcms/ui'
import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageI18nKey,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import { MediaError } from '../../mediaError'
import { MEDIA_UPLOAD_TOAST_ID } from '../isAssetUploadBusy'
import type { SendExternalAssetFile } from './externalAssetUpload'

export function createUploadProgressSender(t: SanityStorageTranslateFn): SendExternalAssetFile {
  return (endpoint, { body, headers }) =>
    sendUploadWithProgress(
      endpoint,
      {
        body,
        headers,
        method: 'POST',
      },
      t
    )
}

export function sendUploadWithProgress(
  endpoint: string,
  {
    body,
    headers,
    method,
  }: {
    body: File | FormData
    headers?: HeadersInit
    method: string
  },
  t: SanityStorageTranslateFn
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, window.location.href)
    const xhr = new XMLHttpRequest()
    const isPayloadSave = body instanceof FormData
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
    const showSaving = () => {
      if (progressToastId !== undefined) {
        toast.loading(sanityStorageTranslate(t, K.uploadSaving), { id: progressToastId })
      }
    }

    xhr.upload.onprogress = ({ lengthComputable, loaded, total }) => {
      if (lengthComputable && total > 0) {
        reportProgress(Math.min(100, Math.floor((loaded / total) * 100)))
      }
    }
    xhr.upload.onloadstart = () => reportProgress(0)
    xhr.upload.onload = () => {
      reportProgress(100)
      if (isPayloadSave) showSaving()
    }
    xhr.open(method, url.href)
    xhr.responseType = 'blob'
    xhr.timeout = 20 * 60 * 1_000
    new Headers(headers).forEach((value, name) => {
      xhr.setRequestHeader(name, value)
    })
    const uploadError = (key: SanityStorageI18nKey) =>
      new MediaError(key, undefined, sanityStorageTranslate(t, key))
    xhr.onerror = () => reject(uploadError(K.uploadNetworkUnavailable))
    xhr.onabort = () => reject(uploadError(K.uploadRequestAborted))
    xhr.ontimeout = () => reject(uploadError(K.uploadRequestTimeout))
    xhr.onload = () => {
      // XHR follows redirects. Only accept a receipt returned by the configured URL.
      if (!isPayloadSave && xhr.responseURL !== url.href) {
        reject(uploadError(K.uploadRedirectMismatch))
        return
      }
      if (!isPayloadSave && xhr.status >= 200 && xhr.status < 300) showSaving()
      try {
        const responseHeaders = new Headers()
        for (const line of xhr.getAllResponseHeaders().trim().split(/\r?\n/)) {
          const separator = line.indexOf(':')
          if (separator > 0)
            responseHeaders.append(line.slice(0, separator), line.slice(separator + 1).trim())
        }
        const noBody = xhr.status === 204 || xhr.status === 205 || xhr.status === 304
        const response = new Response(noBody ? null : (xhr.response as Blob), {
          headers: responseHeaders,
          status: xhr.status,
          statusText: xhr.statusText,
        })
        Object.defineProperty(response, 'url', { value: xhr.responseURL })
        resolve(response)
      } catch (error) {
        reject(error)
      }
    }
    xhr.send(body)
  })
}
