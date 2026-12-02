import { APIError, type PayloadRequest } from 'payload'
import {
  resolveUploadEditsBytesContext,
  type UploadEditsQuery,
  uploadEditsRequireBytesReupload,
} from '@/assets/uploadEdits'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { mediaRequestText } from '@/core/i18n/translate'

export function getUploadEditsFromRequest(req: PayloadRequest): UploadEditsQuery | undefined {
  const raw = req.query?.uploadEdits
  if (raw == null || typeof raw !== 'object') {
    return undefined
  }
  return raw as UploadEditsQuery
}

/** Payload admin sent `uploadEdits` on the request (crop modal save, etc.). */
export function hasUploadEditsOnRequest(req: PayloadRequest): boolean {
  return getUploadEditsFromRequest(req) != null
}

export function uploadEditsRequireBytesReuploadFromRequest(
  req: PayloadRequest,
  args: {
    data?: { width?: unknown; height?: unknown } | null
    originalDoc?: { width?: unknown; height?: unknown } | null
  } = {}
): boolean {
  const ctx = resolveUploadEditsBytesContext(args)
  return uploadEditsRequireBytesReupload(getUploadEditsFromRequest(req), ctx)
}

/** Payload silently skips byte transforms when no Sharp instance is configured. */
export function assertNativeUploadEditsSupported(
  req: PayloadRequest,
  sharpConfigured: boolean,
  args: {
    data?: { width?: unknown; height?: unknown } | null
    originalDoc?: { width?: unknown; height?: unknown } | null
  } = {}
): void {
  if (sharpConfigured || !uploadEditsRequireBytesReuploadFromRequest(req, args)) return
  throw new APIError(mediaRequestText(req, K.imageCropSharpRequired), 400)
}

/** Edit-upload save that only updates focal (or noop default crop); must not call Sanity upload. */
export function isFocalOnlyUploadEdits(
  req: PayloadRequest,
  args: {
    data?: { width?: unknown; height?: unknown } | null
    originalDoc?: { width?: unknown; height?: unknown } | null
  } = {}
): boolean {
  if (!getUploadEditsFromRequest(req)) {
    return false
  }
  return !uploadEditsRequireBytesReuploadFromRequest(req, args)
}

function isAdapterSanityMetadataPatch(data: {
  sanity?: {
    asset?: { _id?: string | null; path?: string | null; _rev?: string | null } | null
  } | null
}): boolean {
  const asset = data.sanity?.asset
  if (asset == null || typeof asset !== 'object') {
    return false
  }
  return Boolean(asset._id?.trim() || asset.path?.trim() || asset._rev?.trim())
}

/** Cloud-storage nested `update` after `handleUpload` (must not merge stale upstream). */
export function isCloudStorageUpstreamMetadataUpdate(
  req: PayloadRequest,
  data: { sanity?: { asset?: { _id?: string | null } | null } | null }
): boolean {
  return Boolean(req.context?.skipCloudStorage) && isAdapterSanityMetadataPatch(data)
}
