import type { SanityClient } from '@sanity/client'
import type { PayloadRequest } from 'payload'
import type { UploadTransport } from '@/core/config'
import type {
  ResolvedImageOptimization,
  ResolvedVideoOptimization,
} from '@/core/config/assetOptimization'
import type { NativeOperation, NativeProcessing } from '@/core/processing/nativeContract'
import type { UploadTicketRequest } from '@/payload/upload-transport/endpoints'
import type { SanityAsset } from '@/sanity/assets'
import type { SanityUploadTicketClaims } from '@/transports/protocol'

export type Media = 'image' | 'video'
export type ProgressHandler = (progress: number, phase: 'processing' | 'upload') => void
/** Document state read at request start; `null` or `undefined` when the request is not an update. */
export type Guard = { updatedAt: string; assetId: string | null }

export type NativeProcessingOptions = {
  client: SanityClient
  cleanupEnabled: boolean
  projectId: string
  dataset: string
  native: Partial<NativeProcessing>
  imageOptimization: ResolvedImageOptimization
  videoOptimization: ResolvedVideoOptimization
  transport?: UploadTransport
  limit: (collection: string, mime: string, filename: string) => number
}

/** A request admitted past every check; the finish stages read it. */
export type Preparation = {
  req: PayloadRequest
  options: NativeProcessingOptions
  client: SanityClient
  target: UploadTicketRequest
  media: Media
  nonce: string
  subject: string
  plan: NativeOperation
  guard: Guard | null | undefined
  storedId: string | undefined
  storedAsset: SanityAsset | undefined
  external: unknown
  originalTransferNonce: string | undefined
  base: SanityUploadTicketClaims
  signing: UploadTransport
  filename: string
  maxOutputBytes: number
  signal: AbortSignal
  onProgress?: ProgressHandler
}
