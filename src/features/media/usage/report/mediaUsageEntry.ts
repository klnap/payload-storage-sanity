export type MediaUsageType = 'collection' | 'global'

/** Whether the reference was found on a published, draft, or historical snapshot. */
export type MediaUsageReferenceLayer = 'published' | 'draft' | 'version'

export type MediaUsageEntry = {
  type: MediaUsageType
  id: number | string
  title: string
  name: string
  collectionSlug: string
  collectionLabel: string
  fieldPath: string
  fieldLabel: string
  referenceLayer: MediaUsageReferenceLayer
  /** ID of the historical version containing the reference. */
  versionId?: number | string
  adminPath: string
}
