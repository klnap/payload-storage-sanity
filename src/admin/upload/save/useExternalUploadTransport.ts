'use client'

import { useTranslation, useUploadHandlers } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import { useEffect, useMemo } from 'react'
import { SANITY_STORAGE_I18N_KEYS as K, type SanityStorageTranslateFn } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import { useMediaTranslation } from '../../useMediaTranslation'
import { createExternalAssetUploadHandler } from './externalAssetUpload'
import { createExternalUploadSender } from './externalUploadRequest'
import { createUploadProgressToast } from './uploadProgressToast'

export type ClientUploadConfig = {
  endpoint: string
  maxSizeBytes?: number
  protocolVersion: number
  ticketPath: `/${string}`
}

/**
 * Owns the visible upload progress and, when an external transport is configured, registers the
 * Payload upload handler that sends the file to it.
 */
export function useExternalUploadTransport({
  apiRoute,
  collectionSlug,
  config,
  documentId,
}: {
  apiRoute: string
  collectionSlug: string | undefined
  config: ClientUploadConfig | undefined
  documentId: number | string | undefined
}) {
  const { t } = useTranslation()
  const mt = useMediaTranslation()
  const { setUploadHandler } = useUploadHandlers()
  const progress = useMemo(
    () =>
      createUploadProgressToast({
        submitting: t('general:submitting'),
        text: (phase, percent) =>
          phase === 'submitting'
            ? t('general:submitting')
            : phase === 'upload'
              ? percent === undefined
                ? t('general:uploading')
                : `${t('general:uploading')} (${percent}%)`
              : percent === undefined
                ? mt(K.processing)
                : mt(K.processingProgress, { percent: String(percent) }),
      }),
    [t, mt]
  )
  const sender = useMemo(() => {
    const send = createExternalUploadSender(t as SanityStorageTranslateFn, progress)
    return async (...args: Parameters<typeof send>) => {
      progress.begin()
      try {
        return await send(...args)
      } finally {
        progress.release()
      }
    }
  }, [t, progress])
  const endpoint = config?.endpoint
  const protocolVersion = config?.protocolVersion
  const ticketPath = config?.ticketPath
  useEffect(() => {
    if (!endpoint || !protocolVersion || !ticketPath || !collectionSlug) return
    const upload = createExternalAssetUploadHandler({
      collection: collectionSlug,
      documentId,
      endpoint,
      protocolVersion,
      sendFile: sender,
      ticketURL: formatAdminURL({ apiRoute, path: ticketPath }),
    })
    setUploadHandler({
      collectionSlug,
      handler: async (args) => {
        try {
          return await upload(args)
        } catch (error) {
          // Payload displays the message in the toast and logs the error with its cause.
          const cancelled = error instanceof MediaError && error.key === K.uploadRequestAborted
          throw new Error(mt(cancelled ? K.uploadRequestAborted : K.externalUploadFailed), {
            cause: error instanceof MediaError ? error : undefined,
          })
        }
      },
    })
  }, [
    apiRoute,
    collectionSlug,
    documentId,
    endpoint,
    mt,
    protocolVersion,
    sender,
    setUploadHandler,
    ticketPath,
  ])
  return { progress, sender }
}
