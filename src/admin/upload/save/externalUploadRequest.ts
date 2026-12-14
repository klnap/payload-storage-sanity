import {
  SANITY_STORAGE_I18N_KEYS as K,
  type SanityStorageI18nKey,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type { SendExternalAssetFile } from './externalAssetUpload'
import type { UploadProgress } from './uploadProgressToast'

export function createExternalUploadSender(
  t: SanityStorageTranslateFn,
  progress?: UploadProgress
): SendExternalAssetFile {
  return (endpoint, { body, headers }) =>
    new Promise((resolve, reject) => {
      const url = new URL(endpoint, window.location.href)
      const xhr = new XMLHttpRequest()
      xhr.open('POST', url.href)
      xhr.responseType = 'blob'
      xhr.timeout = 20 * 60 * 1_000
      new Headers(headers).forEach((value, name) => {
        xhr.setRequestHeader(name, value)
      })
      const uploadError = (key: SanityStorageI18nKey) =>
        new MediaError(key, undefined, sanityStorageTranslate(t, key))
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) progress?.progress(event.loaded / event.total)
      }
      xhr.onerror = () => reject(uploadError(K.uploadNetworkUnavailable))
      xhr.onabort = () => reject(uploadError(K.uploadRequestAborted))
      xhr.ontimeout = () => reject(uploadError(K.uploadRequestTimeout))
      xhr.onload = () => {
        // XHR follows redirects. Only accept a receipt returned by the configured URL.
        if (xhr.responseURL !== url.href) {
          reject(uploadError(K.uploadRedirectMismatch))
          return
        }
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
          if (!response.ok) {
            reject(uploadError(K.externalUploadFailed))
            return
          }
          progress?.progress(undefined, 'submitting')
          resolve(response)
        } catch (error) {
          reject(error)
        }
      }
      xhr.send(body)
    })
}
