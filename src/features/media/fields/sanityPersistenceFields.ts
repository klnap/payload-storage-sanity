import type { Field } from 'payload'

import { sanityAssetJsonGroup, sanityMediaMetadataGroup } from '@/features/media/fields'

/**
 * Persistence-only Sanity asset and technical metadata fields.
 * Appended at collection root, outside tabs, and hidden from admin.
 */
export function sanityHiddenPersistenceFields(): Field[] {
  return [sanityAssetJsonGroup(), sanityMediaMetadataGroup()]
}
