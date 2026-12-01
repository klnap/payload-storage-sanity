import { canAccessAdmin } from 'payload'
import type { SanityStoragePluginOptions } from '@/core/config'
import type { SanityUsageAccess } from '@/core/config/usageAccess'

export function resolveSanityUsageAccess(
  usage: NonNullable<SanityStoragePluginOptions['admin']>['usage'],
  collectionSlugs: ReadonlySet<string>
): SanityUsageAccess | undefined {
  if (usage === false || collectionSlugs.size === 0) return
  if (usage && typeof usage === 'object' && 'access' in usage && usage.access !== undefined) {
    return typeof usage.access === 'function' ? usage.access : undefined
  }

  return async ({ req }) => {
    if (!req.user?.collection) return false
    await canAccessAdmin({ req })
    for (const slug of collectionSlugs) {
      const read = req.payload.collections[slug]?.config.access?.read
      // A row filter grants access to documents, while the snapshot covers the whole project.
      if (read && (await read({ req })) === true) return true
    }
    return false
  }
}
