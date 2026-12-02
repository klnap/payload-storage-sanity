import type { UploadTransport } from '@/core/config'
import { SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import { MAX_CLOUDFLARE_SANITY_UPLOAD_BYTES } from './transports/cloudflare/limits'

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
  const endpoint = typeof workerUrl === 'string' ? URL.parse(workerUrl) : null
  if (
    !endpoint ||
    (endpoint.protocol !== 'https:' &&
      !(
        endpoint.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
      )) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  ) {
    throw new Error(
      'payload-storage-sanity: set SANITY_UPLOAD_WORKER_URL to an HTTPS Worker URL or a local loopback HTTP URL.'
    )
  }
  if (endpoint.pathname !== '/' && endpoint.pathname !== SANITY_STORAGE_PATHS.workerUpload) {
    throw new Error(
      `payload-storage-sanity: workerUrl must be the Worker origin or its ${SANITY_STORAGE_PATHS.workerUpload} URL.`
    )
  }
  if (typeof secret !== 'string' || new TextEncoder().encode(secret.trim()).length < 32) {
    throw new Error(
      'payload-storage-sanity: set SANITY_UPLOAD_SECRET to a secret of at least 32 bytes.'
    )
  }
  if (
    !Number.isSafeInteger(maxSizeBytes) ||
    maxSizeBytes <= 0 ||
    maxSizeBytes > MAX_CLOUDFLARE_SANITY_UPLOAD_BYTES
  ) {
    throw new Error(
      'payload-storage-sanity: maxSizeBytes must be between 1 and 100000000 bytes for the Cloudflare Sanity transport.'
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
