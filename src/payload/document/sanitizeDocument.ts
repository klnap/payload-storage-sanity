import { mediaSyncStatus, readMediaSync } from '@/assets/sync/assetSync'
import { isUnavailableSyncStatus, resolveMediaSyncStatus } from '@/assets/sync/status'
import type { SanityMediaDocument } from '@/assets/document'
import { getSanityAssetId, getSanityAssetPath, getSanityAssetUrl } from '@/sanity/assets'
import { isPersistedHttpUrl } from '@/sanity/cdn'

export function hasUpstreamLocators(doc: SanityMediaDocument): boolean {
  const path = getSanityAssetPath(doc)?.trim()
  const url = getSanityAssetUrl(doc)?.trim()
  return Boolean(path || url)
}

/** Sanity stores its asset identity in the snapshot instead of cloud-storage's object key. */
export function stripMediaDocumentJunkKeys<T extends Record<string, unknown>>(doc: T): T {
  if (!('_objectKey' in doc)) return doc
  const next = { ...doc }
  delete next._objectKey
  return next
}

/** Ensures media documents never expose broken upstream URLs to the Admin UI or APIs. */
export function sanitizeMediaDocument<T extends SanityMediaDocument>(doc: T): T {
  const cleaned = stripMediaDocumentJunkKeys(doc as T & Record<string, unknown>) as T
  const hasUpstream = hasUpstreamLocators(cleaned)
  const hasId = Boolean(getSanityAssetId(cleaned)?.trim())

  if (!hasId && !hasUpstream) {
    return cleaned
  }

  let status = resolveMediaSyncStatus({
    stored: mediaSyncStatus(cleaned),
    hasAssetId: hasId,
    hasUpstream,
  })

  if (!isUnavailableSyncStatus(status) && !hasUpstream && hasId) {
    status = 'missing'
  }

  const existingSync = readMediaSync(cleaned)
  const checkedAt = existingSync.checkedAt ?? cleaned.createdAt ?? new Date().toISOString()

  if (isUnavailableSyncStatus(status) || (!hasUpstream && hasId)) {
    const persistedUrl = isPersistedHttpUrl(cleaned.url) ? cleaned.url : null
    return {
      ...cleaned,
      sync: {
        ...existingSync,
        status: status ?? 'missing',
        checkedAt,
      },
      url: isUnavailableSyncStatus(status) ? null : persistedUrl,
      thumbnailURL: null,
    }
  }

  return {
    ...cleaned,
    sync: {
      ...existingSync,
      status: status ?? 'available',
      checkedAt,
    },
  }
}
