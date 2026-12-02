import type { CollectionBeforeChangeHook, PayloadRequest } from 'payload'
import { VIDEO_UPLOAD_MEASUREMENT_FIELD, type VideoUploadMeasurement } from '@/core/contracts'
import type { SanityAsset } from '@/sanity/assets'

const measurements = new WeakMap<PayloadRequest, VideoUploadMeasurement>()

/** Client measurements are optional presentation hints, scoped to this upload. */
export const prepareVideoUploadMeasurement: CollectionBeforeChangeHook = ({ data, req }) => {
  const raw: unknown = data[VIDEO_UPLOAD_MEASUREMENT_FIELD]
  delete data[VIDEO_UPLOAD_MEASUREMENT_FIELD]
  if (!req.user || !raw || typeof raw !== 'object' || Array.isArray(raw)) return data

  const { width, height, fileSize, sourceHash } = raw as Record<string, unknown>
  const dimension = (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 65535
      ? value
      : null
  if (
    typeof fileSize !== 'number' ||
    !Number.isSafeInteger(fileSize) ||
    fileSize <= 0 ||
    (sourceHash !== undefined &&
      (typeof sourceHash !== 'string' || !/^[a-f0-9]{40}$/.test(sourceHash)))
  )
    return data

  measurements.set(req, {
    width: dimension(width),
    height: dimension(height),
    fileSize,
    sourceHash: typeof sourceHash === 'string' ? sourceHash : undefined,
  })
  return data
}

export function readVideoUploadMeasurement(req: PayloadRequest, asset: SanityAsset) {
  const measurement = measurements.get(req)
  if (
    !measurement ||
    asset._type !== 'sanity.fileAsset' ||
    asset.size !== measurement.fileSize ||
    (measurement.sourceHash && measurement.sourceHash !== asset.sha1hash)
  )
    return undefined

  return measurement
}
