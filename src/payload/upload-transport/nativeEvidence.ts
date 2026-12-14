import { createHash } from 'node:crypto'
import type { PayloadRequest } from 'payload'
import type { UploadTransport } from '@/core/config'
import { lockTransactionKey } from '@/payload/lifecycle/asset-lock/transactionLock'

export const NATIVE_AUDIENCE = 'https://payload-storage-sanity.invalid/server-processing'

import { NATIVE_VIDEO_BYTES } from '@/core/processing/nativeLimits'
export const NATIVE_PROOF_TTL = 5 * 60 * 1000

export function nativeEvidence(req: PayloadRequest, input: unknown) {
  if (
    !input ||
    typeof input !== 'object' ||
    !Object.hasOwn(input, 'sanityProcessing') ||
    !('sanityProcessing' in input)
  )
    return
  return { context: input.sanityProcessing, transport: nativeSigningTransport(req) }
}

export function nativeSigningTransport(req: PayloadRequest): UploadTransport {
  const secret = createHash('sha256')
    .update('payload-storage-sanity:processing:v1\0')
    .update(req.payload.secret)
    .digest('hex')
  return { endpoint: NATIVE_AUDIENCE, maxSizeBytes: NATIVE_VIDEO_BYTES, protocolVersion: 2, secret }
}

export function lockProcessing(req: PayloadRequest, nonce: string) {
  return lockTransactionKey(
    req,
    `payload-storage-sanity:processing:${nonce}`,
    'Processing operation lock'
  )
}
