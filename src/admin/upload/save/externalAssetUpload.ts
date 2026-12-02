import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '../../mediaError'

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
    const ticketResponse = await fetcher(options.ticketURL, {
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
    if (!ticketResponse.ok) {
      throw new MediaError(K.externalUploadTicketFailed, { status: String(ticketResponse.status) })
    }
    const ticket = (await ticketResponse.json()) as {
      endpoint?: unknown
      expiresInMs?: unknown
      protocolVersion?: unknown
      ticket?: unknown
    }
    if (
      ticket.endpoint !== options.endpoint ||
      ticket.protocolVersion !== options.protocolVersion ||
      typeof ticket.ticket !== 'string'
    ) {
      throw new MediaError(K.externalUploadTicketMismatch)
    }
    const request = {
      headers: { Authorization: `Bearer ${ticket.ticket}`, 'Content-Type': mimeType },
      body: file,
    }
    const uploadResponse = options.sendFile
      ? await options.sendFile(options.endpoint, request)
      : await fetcher(options.endpoint, { ...request, method: 'POST', redirect: 'error' })
    if (!uploadResponse.ok) {
      throw new MediaError(K.externalUploadResponseFailed, {
        status: String(uploadResponse.status),
      })
    }
    const result = (await uploadResponse.json()) as { receipt?: unknown }
    if (typeof result.receipt !== 'string') {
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
