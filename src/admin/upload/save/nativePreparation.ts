import { formatAdminURL } from 'payload/shared'
import { SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import { SANITY_STORAGE_I18N_KEYS as K, type SanityStorageI18nKey } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type { NativeOperation } from '@/core/processing/nativeContract'
import type { PreparedPoster, PreparedUpload } from '@/core/processing/preparedUpload'
import { createExternalAssetUploadHandler, type SendExternalAssetFile } from './externalAssetUpload'

type Target = {
  collection: string
  documentId?: number | string
  filename: string
  mimeType: string
  size: number
}
type Source =
  | File
  | { assetId: string; filename: string; mimeType: string; size: number }
  | PreparedUpload
type Transport = { endpoint: string; protocolVersion: number; ticketPath: `/${string}` }

export async function nativePreparation({
  apiRoute,
  collection,
  documentId,
  operation,
  source,
  transport,
  sendFile,
  signal,
  onProgress,
  allowOriginal,
}: {
  apiRoute: string
  collection: string
  documentId?: number | string | null
  operation: NativeOperation
  source: Source
  transport?: Transport
  sendFile?: SendExternalAssetFile
  signal: AbortSignal
  onProgress?: (progress: number, phase?: 'processing' | 'upload') => void
  allowOriginal?: boolean
}): Promise<PreparedUpload | PreparedPoster | undefined> {
  const local = source instanceof File
  const target: Target = {
    collection,
    ...(documentId == null ? {} : { documentId }),
    filename: local ? source.name : source.filename,
    mimeType: local ? source.type : source.mimeType,
    size: source.size,
  }
  const external =
    'clientUploadContext' in source
      ? source.clientUploadContext
      : local && transport
        ? await createExternalAssetUploadHandler(
            {
              collection,
              documentId,
              endpoint: transport.endpoint,
              protocolVersion: transport.protocolVersion,
              sendFile,
              ticketURL: formatAdminURL({ apiRoute, path: transport.ticketPath }),
            },
            (input, init) => fetch(input, { ...init, signal })
          )({ file: source })
        : undefined
  signal.throwIfAborted()
  const original = external && {
    filename: target.filename,
    mimeType: target.mimeType,
    size: target.size,
    clientUploadContext: external as PreparedUpload['clientUploadContext'],
  }
  const url = formatAdminURL({ apiRoute, path: SANITY_STORAGE_PATHS.processing })
  const nonce = crypto.randomUUID()
  const cancel = () => {
    void fetch(formatAdminURL({ apiRoute, path: `${SANITY_STORAGE_PATHS.processing}/${nonce}` }), {
      method: 'DELETE',
      credentials: 'same-origin',
      redirect: 'error',
    }).catch(() => undefined)
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/octet-stream',
        ...(onProgress && operation.kind !== 'poster' && { Accept: 'application/x-ndjson' }),
        'X-Sanity-Processing': encodeURIComponent(
          JSON.stringify({
            nonce,
            target: { ...target, operation: documentId == null ? 'create' : 'update' },
            operation,
            external,
            ...('assetId' in source && { sourceAssetId: source.assetId }),
          })
        ),
      },
      body: local && !external ? source : undefined,
      signal,
    }).catch((error: unknown) => {
      signal.throwIfAborted()
      throw new MediaError(
        K.nativeProcessingFailed,
        undefined,
        error instanceof Error ? error.message : undefined
      )
    })
    signal.throwIfAborted()
    if (response.headers.get('Content-Type') === 'application/x-ndjson' && response.body) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = ''
      try {
        for (;;) {
          const { value, done } = await reader.read()
          signal.throwIfAborted()
          if (done) break
          buffer += value
          const lines = buffer.split('\n')
          buffer = lines.pop() ?? ''
          for (const line of lines) {
            const event = JSON.parse(line) as {
              progress?: number
              phase?: 'processing' | 'upload'
              status?: number
              result?: PreparedUpload & { key?: SanityStorageI18nKey }
            }
            if (typeof event.progress === 'number') onProgress?.(event.progress, event.phase)
            if (event.status === 204) return
            if (event.status === 200) return event.result
            if (event.status === 429 && allowOriginal) return original
            if (event.status === 499) throw new DOMException('Processing cancelled.', 'AbortError')
            if (event.status) throw processingError(event.result?.key)
          }
        }
      } finally {
        await reader.cancel().catch(() => undefined)
      }
      throw new MediaError(K.nativeProcessingFailed)
    }
    if (response.status === 429 && allowOriginal) return original
    if (!response.ok) {
      const body = (await response.json().catch(() => undefined)) as
        | { key?: SanityStorageI18nKey }
        | undefined
      const key = body?.key
      throw processingError(key)
    }
    if (response.status === 204) return
    return (await response.json()) as PreparedUpload | PreparedPoster
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

function processingError(key?: SanityStorageI18nKey) {
  return new MediaError(key && Object.values(K).includes(key) ? key : K.nativeProcessingFailed)
}
