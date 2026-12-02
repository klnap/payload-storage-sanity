import { APIError, type Endpoint, type PayloadHandler } from 'payload'
import { mediaEndpointPath, SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import {
  SANITY_STORAGE_I18N_KEYS,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'
import { defaultSanitySyncAccess } from '../sync/settings/defaultSyncAccess'
import type { SanitySyncAccessFn } from '../sync/settings/sanitySyncAccess'

export type CreateMediaUsageEndpointArgs = {
  mediaCollectionSlug: string
  /** Default: Payload admin auth collection only (same as reconcile). */
  access?: SanitySyncAccessFn
}

export function createMediaUsageEndpoint({
  mediaCollectionSlug,
  access = defaultSanitySyncAccess,
}: CreateMediaUsageEndpointArgs): Endpoint {
  const handler: PayloadHandler = async (req) => {
    const t = req.t as SanityStorageTranslateFn

    if (!access({ req })) {
      return Response.json(
        { error: sanityStorageTranslate(t, SANITY_STORAGE_I18N_KEYS.apiUnauthorized) },
        { status: 401 }
      )
    }

    const rawId: unknown = req.routeParams?.id

    if ((typeof rawId !== 'string' && typeof rawId !== 'number') || rawId === '') {
      return Response.json(
        { error: sanityStorageTranslate(t, SANITY_STORAGE_I18N_KEYS.apiMissingMediaId) },
        { status: 400 }
      )
    }

    const mediaId = /^\d+$/.test(String(rawId)) ? Number(rawId) : String(rawId)

    try {
      await req.payload.findByID({
        collection: mediaCollectionSlug,
        id: mediaId,
        depth: 0,
        // Caller must be able to read the media item itself; no privileged lookup.
        overrideAccess: false,
        req,
      })
    } catch (error) {
      if (error instanceof APIError) {
        const status = error.status ?? 403
        const messageKey =
          status === 404
            ? SANITY_STORAGE_I18N_KEYS.apiNotFound
            : SANITY_STORAGE_I18N_KEYS.apiForbidden
        return Response.json({ error: sanityStorageTranslate(t, messageKey) }, { status })
      }
      return Response.json(
        { error: sanityStorageTranslate(t, SANITY_STORAGE_I18N_KEYS.apiNotFound) },
        { status: 404 }
      )
    }

    try {
      const { findMediaUsage } = await import('@/payload/usage/scan/findAssetUsage')
      const usages = await findMediaUsage({
        config: req.payload.config,
        mediaCollectionSlug,
        mediaId,
        payload: req.payload,
        req,
        // User-visible listing: scan as the requester; never return inaccessible documents.
        overrideAccess: false,
      })

      return Response.json({ usages })
    } catch (err) {
      req.payload.logger?.error?.(
        `Failed to find media usage: ${err instanceof Error ? err.message : String(err)}`
      )
      return Response.json(
        { error: sanityStorageTranslate(t, SANITY_STORAGE_I18N_KEYS.apiMediaUsageFailed) },
        { status: 500 }
      )
    }
  }

  return {
    method: 'get',
    path: mediaEndpointPath(SANITY_STORAGE_PATHS.usage, mediaCollectionSlug),
    handler,
  }
}
