import { APIError, type CollectionBeforeOperationHook } from 'payload'
import { resolvePublicUrl } from '@/assets/delivery'
import type { SanityMediaDocument } from '@/assets/document'
import { uploadEditsRequireBytesReupload } from '@/assets/uploadEdits'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { mediaRequestText } from '@/core/i18n/translate'
import { getUploadEditsFromRequest } from '@/payload/lifecycle/update'
import { getSanityAssetId, getSanityAssetMetadata } from '@/sanity/assets'
import { requestWithoutUploadEdits } from '../uploadContext'

/** Persists top-level `url` / dimensions before Payload fetches the file for crop (uses `originalDoc`). */
export function createSanityMediaEnsureCropSourceUrlBeforeOperationHook(options?: {
  cdnBaseUrl?: string
}): CollectionBeforeOperationHook {
  return async ({ args, collection, operation, overrideAccess, req }) => {
    if (operation !== 'update' || req.file) {
      return args
    }
    const edits = getUploadEditsFromRequest(req)
    if (!edits) {
      return args
    }
    if (!collection.upload) {
      return args
    }
    const rawId = 'id' in args ? (args as { id: unknown }).id : undefined
    if (rawId == null || rawId === '') {
      return args
    }
    if (typeof rawId !== 'string' && typeof rawId !== 'number') {
      return args
    }
    const id = rawId

    const doc = (await req.payload.findByID({
      collection: collection.slug,
      id,
      depth: 0,
      overrideAccess: edits.sourceAssetId == null || overrideAccess === true,
      req,
    })) as SanityMediaDocument | undefined

    if (!doc) {
      return args
    }

    if (edits.sourceAssetId != null && edits.sourceAssetId !== getSanityAssetId(doc)) {
      throw new APIError(mediaRequestText(req, K.imageCropOriginalChanged), 409)
    }

    if (
      !uploadEditsRequireBytesReupload(edits, {
        docWidth: doc.width,
        docHeight: doc.height,
      })
    ) {
      return args
    }

    const hasTopLevelUrl = typeof doc.url === 'string' && doc.url.trim().length > 0
    const widthOk = typeof doc.width === 'number' && doc.width > 0
    const heightOk = typeof doc.height === 'number' && doc.height > 0

    if (hasTopLevelUrl && widthOk && heightOk) {
      return args
    }

    const patch: Record<string, unknown> = {}
    if (!hasTopLevelUrl) {
      const publicUrl = resolvePublicUrl(doc, { cdnBaseUrl: options?.cdnBaseUrl })
      if (publicUrl) {
        patch.url = publicUrl
      }
    }

    const dimensions = getSanityAssetMetadata(doc)?.dimensions
    if (!widthOk && dimensions?.width != null) {
      patch.width = dimensions.width
    }
    if (!heightOk && dimensions?.height != null) {
      patch.height = dimensions.height
    }

    if (Object.keys(patch).length === 0) {
      return args
    }

    await req.payload.update({
      collection: collection.slug,
      id,
      data: patch,
      depth: 0,
      overrideAccess: true,
      context: {
        ...req.context,
        skipCloudStorage: true,
      },
      req: requestWithoutUploadEdits(req),
    })

    return args
  }
}
