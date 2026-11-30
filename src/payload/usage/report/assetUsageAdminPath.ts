import type { SanitizedConfig } from 'payload'
import { formatAdminURL } from 'payload/shared'

import type { MediaUploadTarget } from '../scan/collectAssetUploadTargets'

/** Admin URL for the referencing document or historical version. */
export function buildMediaUsageAdminPath(args: {
  config: SanitizedConfig
  target: MediaUploadTarget
  documentId: number | string
  versionId?: number | string
}): string {
  const { config, target, documentId, versionId } = args
  const adminRoute = config.routes.admin
  const serverURL = config.serverURL

  if (target.type === 'global') {
    const path = formatAdminURL({
      adminRoute,
      path: `/globals/${target.collectionSlug}`,
      serverURL,
    })
    return versionId == null ? path : `${path}?version=${encodeURIComponent(String(versionId))}`
  }

  const path = formatAdminURL({
    adminRoute,
    path: `/collections/${target.collectionSlug}/${documentId}`,
    serverURL,
  })
  return versionId == null ? path : `${path}?version=${encodeURIComponent(String(versionId))}`
}
