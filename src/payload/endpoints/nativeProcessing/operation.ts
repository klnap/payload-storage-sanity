import type { PayloadRequest } from 'payload'
import { uploadRequiresServerValidation, validateMimeType } from 'payload/shared'
import { classifyMedia } from '@/core/config'
import type { Crop, NativeOperation } from '@/core/processing/nativeContract'
import { nativeMediaLimit } from '@/core/processing/nativeLimits'
import type { UploadTicketRequest } from '@/payload/upload-transport/endpoints'
import type { NativeProcessingOptions } from './types'

const isTimestamp = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 120

/** The optional poster timestamp: `{}` when absent, `undefined` when present but invalid. */
function posterTimestampOf(input: object): { timestamp?: number } | undefined {
  const value = 'posterTimestamp' in input ? input.posterTimestamp : undefined
  if (value === undefined) return {}
  return isTimestamp(value) ? { timestamp: value } : undefined
}

export function parseOperation(input: unknown): NativeOperation | undefined {
  if (!input || typeof input !== 'object' || !('kind' in input)) return
  if (input.kind === 'poster')
    return 'timestamp' in input && isTimestamp(input.timestamp)
      ? { kind: 'poster', timestamp: input.timestamp }
      : undefined
  const poster = posterTimestampOf(input)
  if (!poster) return
  const posterRequired = 'posterRequired' in input && input.posterRequired === true
  if (input.kind === 'optimize')
    return {
      kind: 'optimize',
      posterTimestamp: poster.timestamp,
      posterRequired: poster.timestamp !== undefined && posterRequired,
    }
  if (input.kind !== 'crop' || !('rect' in input) || !input.rect || typeof input.rect !== 'object')
    return
  const rect = input.rect as Crop
  if (
    !['left', 'top', 'width', 'height'].every((key) => {
      const value = rect[key as keyof Crop]
      return Number.isSafeInteger(value) && value >= 0 && value <= 32768
    }) ||
    !rect.width ||
    !rect.height
  )
    return
  return { kind: 'crop', rect, posterTimestamp: poster.timestamp, posterRequired }
}

/** Checks the requested operation against the collection's upload config and the native adapters. */
export function admitOperation(
  req: PayloadRequest,
  options: NativeProcessingOptions,
  target: UploadTicketRequest,
  plan: NativeOperation
) {
  const config = req.payload.collections[target.collection]?.config
  const media = classifyMedia({
    mimeType: target.mimeType,
    filename: target.filename,
  }).mediaType
  if (
    config?.upload?.adapter !== 'sanity' ||
    (media !== 'video' && media !== 'image') ||
    !options.native[media] ||
    !nativeMediaLimit(target.mimeType) ||
    uploadRequiresServerValidation({
      allowRestrictedFileTypes: config.upload.allowRestrictedFileTypes,
      filename: target.filename,
      mimeType: target.mimeType,
    }) ||
    (plan.kind === 'crop' && config.upload.crop === false) ||
    (plan.kind === 'poster' && media !== 'video') ||
    (plan.kind === 'optimize' &&
      plan.posterRequired &&
      (media !== 'video' || !(options.videoOptimization || undefined)?.removeAudio)) ||
    !validateMimeType(target.mimeType, config.upload.mimeTypes ?? [])
  )
    return
  return { media, upload: config.upload }
}
