import type { SanityClient } from '@sanity/client'
import type { Endpoint, PayloadRequest } from 'payload'
import { SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import { defaultSanitySyncAccess } from '@/payload/sync/settings/defaultSyncAccess'
import type { SanitySyncAccessFn } from '@/payload/sync/settings/sanitySyncAccess'
import { retrySanityAssetCleanup } from './runner'

export function createSanityAssetCleanupEndpoint({
  client,
  collectionSlugs,
  access = defaultSanitySyncAccess,
}: {
  client: SanityClient
  collectionSlugs: readonly string[]
  access?: SanitySyncAccessFn
}): Endpoint {
  return {
    method: 'post',
    path: SANITY_STORAGE_PATHS.assetCleanupReconcile,
    handler: async (req: PayloadRequest) => {
      if (access({ req }) !== true) {
        return Response.json(
          { error: 'Not authorized to reconcile asset cleanup.' },
          { status: 403 }
        )
      }
      if (!/postgres/.test(req.payload.db.packageName ?? '')) {
        return Response.json(
          { error: 'Sanity asset cleanup retries require the PostgreSQL transaction adapter.' },
          { status: 503 }
        )
      }
      try {
        const report = await retrySanityAssetCleanup({
          payload: req.payload,
          client,
          collectionSlugs,
        })
        return Response.json(report)
      } catch (error) {
        req.payload.logger.error({ err: error }, 'Sanity asset cleanup reconciliation failed.')
        return Response.json(
          { error: 'Sanity asset cleanup reconciliation failed.' },
          { status: 500 }
        )
      }
    },
  }
}
