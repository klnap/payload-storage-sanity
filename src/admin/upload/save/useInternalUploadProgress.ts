import { useForm, useWatchForm } from '@payloadcms/ui'
import { useLayoutEffect } from 'react'
import type { SanityStorageTranslateFn } from '@/core/i18n'
import { sendUploadWithProgress } from './uploadProgress'

const pendingSaves = new Map<FormData, SanityStorageTranslateFn>()

function trackUpload(body: FormData, t: SanityStorageTranslateFn) {
  if (pendingSaves.size === 0) {
    const fetch = window.fetch
    const restore = () => {
      if (pendingSaves.size !== 0) return
      clearTimeout(expire)
      if (window.fetch === fetchWithUploadProgress) window.fetch = fetch
    }
    const fetchWithUploadProgress: typeof fetch = (input, init) => {
      if (init?.body instanceof FormData && pendingSaves.has(init.body)) {
        const translate = pendingSaves.get(init.body)!
        pendingSaves.delete(init.body)
        restore()
        if (typeof input === 'string') {
          const url = new URL(input, window.location.href)
          const method = init.method?.toUpperCase()
          if (
            url.origin === window.location.origin &&
            !init.signal &&
            (method === 'POST' || method === 'PATCH')
          ) {
            return sendUploadWithProgress(
              url.href,
              { body: init.body, headers: init.headers, method },
              translate
            )
          }
        }
      }
      return fetch(input, init)
    }
    // Payload submits immediately after serializing. Restore fetch if it never sends the form.
    const expire = setTimeout(() => {
      pendingSaves.clear()
      restore()
    }, 0)
    window.fetch = fetchWithUploadProgress
  }
  pendingSaves.set(body, t)
}

export function useInternalUploadProgress(t: SanityStorageTranslateFn) {
  const form = useForm()
  useWatchForm()
  useLayoutEffect(() => {
    const createFormData = form.createFormData
    const trackFile: typeof createFormData = async (overrides, options) => {
      const body = await createFormData(overrides, options)
      if (body.get('file') instanceof File) trackUpload(body, t)
      return body
    }
    form.createFormData = trackFile
    return () => {
      if (form.createFormData === trackFile) form.createFormData = createFormData
    }
  })
}
