import type { Field } from 'payload'

import { sanityAssetJsonGroup, sanityMediaPosterGroup } from './assetFields'

/**
 * Persistence-only Sanity asset fields.
 * Appended at collection root, outside tabs, and hidden from admin.
 */
export function sanityHiddenPersistenceFields(restrictReads = false): Field[] {
  return [sanityAssetJsonGroup(restrictReads), sanityMediaPosterGroup(restrictReads)]
}
