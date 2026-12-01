import type { UploadTransport } from '@/core/config'
import { SANITY_STORAGE_PATHS } from '@/core/endpointPaths'

const DEFAULT_MAX_SIZE_BYTES = 50 * 1024 * 1024

export type CloudflareTransportOptions = {
  workerUrl: string
  secret: string
  maxSizeBytes?: number
}

export function cloudflareTransport({
  workerUrl,
  secret,
  maxSizeBytes = DEFAULT_MAX_SIZE_BYTES,
}: CloudflareTransportOptions): UploadTransport {
  const endpoint = new URL(workerUrl)
  if (endpoint.pathname !== '/' && endpoint.pathname !== SANITY_STORAGE_PATHS.workerUpload) {
    throw new Error(
      `payload-storage-sanity: workerUrl must be the Worker origin or its ${SANITY_STORAGE_PATHS.workerUpload} URL.`
    )
  }
  endpoint.pathname = SANITY_STORAGE_PATHS.workerUpload
  return {
    endpoint: endpoint.href,
    maxSizeBytes,
    protocolVersion: 2,
    secret,
  }
}
