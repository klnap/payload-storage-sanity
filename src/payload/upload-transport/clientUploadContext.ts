import type { PayloadRequest } from 'payload'

export const SANITY_UPLOAD_CONTEXT_KEY = 'sanityStorageExternalUploadContext'

export function readClientUploadContext(req: PayloadRequest): unknown {
  const file = req.file as { clientUploadContext?: unknown } | undefined
  return (
    file?.clientUploadContext ??
    req.context?.[SANITY_UPLOAD_CONTEXT_KEY] ??
    req.context?.payloadClientUploadContext
  )
}
