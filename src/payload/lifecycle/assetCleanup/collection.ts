import type { CollectionConfig } from 'payload'

export const SANITY_ASSET_CLEANUP_COLLECTION = 'sanity-storage-asset-cleanup'

/** Durable retry records for Sanity deletions that must run after Payload commits. */
export const sanityAssetCleanupCollection: CollectionConfig = {
  slug: SANITY_ASSET_CLEANUP_COLLECTION,
  admin: { hidden: true },
  access: {
    create: () => false,
    delete: () => false,
    read: () => false,
    update: () => false,
  },
  fields: [
    { name: 'assetKey', type: 'text', required: true, unique: true },
    { name: 'projectId', type: 'text', required: true },
    { name: 'dataset', type: 'text', required: true },
    { name: 'assetId', type: 'text', required: true },
    { name: 'transactionId', type: 'text', required: true, index: true },
    { name: 'status', type: 'select', options: ['pending', 'retained'], required: true },
    { name: 'attempts', type: 'number', required: true, defaultValue: 0 },
    { name: 'lastError', type: 'text' },
    { name: 'lastAttemptAt', type: 'date' },
  ],
}
