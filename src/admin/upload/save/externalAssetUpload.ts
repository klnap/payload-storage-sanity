import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'

export type SendExternalAssetFile = (
  endpoint: string,
  request: { body: File; headers: Record<string, string> }
) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>

type ExternalUploadOptions = {
  ticketURL: string
  endpoint: string
  protocolVersion: number
  collection: string
  documentId?: string | number | null
  sendFile?: SendExternalAssetFile
}

type ExternalUploadContext = {
  sanityUpload: { protocolVersion: number; ticket: string; receipt: string }
}

export function createExternalAssetUploadHandler(
  options: ExternalUploadOptions,
  fetcher: typeof fetch = fetch
) {
  // A handler is scoped to one collection, document and transport configuration.
  const receipts = new WeakMap<File, { context: ExternalUploadContext; validUntil: number }>()
  const pending = new WeakMap<File, Promise<ExternalUploadContext>>()

  async function upload(file: File): Promise<ExternalUploadContext> {
    const mimeType = file.type || 'application/octet-stream'
    const requestStartedAt = performance.now()
    let ticketResponse: Response
    try {
      ticketResponse = await fetcher(options.ticketURL, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'error',
        body: JSON.stringify({
          collection: options.collection,
          ...(options.documentId == null ? {} : { documentId: options.documentId }),
          filename: file.name,
          mimeType,
          operation: options.documentId == null ? 'create' : 'update',
          size: file.size,
        }),
      })
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new MediaError(K.uploadRequestAborted)
      }
      throw new MediaError(K.externalUploadTicketUnavailable)
    }
    if (ticketResponse.status === 413) throw new MediaError(K.externalUploadTooLarge)
    if (!ticketResponse.ok) {
      throw new MediaError(K.externalUploadTicketFailed, { status: String(ticketResponse.status) })
    }
    const ticket = (await ticketResponse.json().catch(() => null)) as {
      endpoint?: unknown
      expiresInMs?: unknown
      protocolVersion?: unknown
      ticket?: unknown
    } | null
    if (
      !ticket ||
      ticket.endpoint !== options.endpoint ||
      ticket.protocolVersion !== options.protocolVersion ||
      typeof ticket.ticket !== 'string' ||
      !ticket.ticket.trim()
    ) {
      throw new MediaError(K.externalUploadTicketMismatch)
    }
    const request = {
      headers: { Authorization: `Bearer ${ticket.ticket}`, 'Content-Type': mimeType },
      body: file,
    }
    let uploadResponse: Awaited<ReturnType<SendExternalAssetFile>>
    try {
      uploadResponse = options.sendFile
        ? await options.sendFile(options.endpoint, request)
        : await fetcher(options.endpoint, { ...request, method: 'POST', redirect: 'error' })
    } catch (error) {
      if (error instanceof MediaError && error.key !== K.uploadNetworkUnavailable) throw error
      if (error instanceof Error && error.name === 'AbortError') {
        throw new MediaError(K.uploadRequestAborted)
      }
      const endpoint = URL.parse(options.endpoint)
      const isLocal =
        endpoint?.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
      throw new MediaError(
        isLocal ? K.externalUploadLocalUnavailable : K.externalUploadServiceUnavailable
      )
    }
    if (uploadResponse.status === 413) throw new MediaError(K.externalUploadTooLarge)
    if (!uploadResponse.ok) {
      throw new MediaError(K.externalUploadResponseFailed, {
        status: String(uploadResponse.status),
      })
    }
    const result = (await uploadResponse.json().catch(() => null)) as { receipt?: unknown } | null
    if (typeof result?.receipt !== 'string' || !result.receipt.trim()) {
      throw new MediaError(K.externalUploadReceiptMissing)
    }
    const context = {
      sanityUpload: {
        protocolVersion: options.protocolVersion,
        receipt: result.receipt,
        ticket: ticket.ticket,
      },
    }
    if (
      file.type.startsWith('video/') &&
      typeof ticket.expiresInMs === 'number' &&
      Number.isFinite(ticket.expiresInMs)
    ) {
      // Start the TTL before the ticket request, so network time and clock skew cannot extend it.
      receipts.set(file, { context, validUntil: requestStartedAt + ticket.expiresInMs })
    }
    return context
  }

  return async ({ file }: { file: File }): Promise<ExternalUploadContext> => {
    if (!file.type.startsWith('video/')) return upload(file)
    const saved = receipts.get(file)
    if (saved && saved.validUntil > performance.now() + 5_000) return saved.context
    receipts.delete(file)
    const inFlight = pending.get(file)
    if (inFlight) return inFlight
    const transfer = upload(file).finally(() => pending.delete(file))
    pending.set(file, transfer)
    return transfer
  }
}
