import type {
  CollectionAfterChangeHook,
  CollectionBeforeChangeHook,
  CollectionBeforeDeleteHook,
} from 'payload'
import type { SanityMediaDocument } from '@/assets/document'
import { sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'
import { getSanityAssetFromMedia } from '@/sanity/assets'
import { resolveSanityAssetIdentity } from './identity'
import { guardSanityAssetAssociation, scheduleSanityAssetCleanup } from './runner'

type HookOptions = {
  collectionSlugs: readonly string[]
  projectId: string
  dataset: string
}

function identities(doc: SanityMediaDocument, options: HookOptions) {
  const found = [
    resolveSanityAssetIdentity(getSanityAssetFromMedia(doc), options.projectId, options.dataset),
    resolveSanityAssetIdentity(doc.poster?.sanity?.asset, options.projectId, options.dataset),
  ]
  return found.filter((identity): identity is NonNullable<typeof identity> => identity !== null)
}

async function enqueueRemovedAssets(
  previous: SanityMediaDocument,
  next: SanityMediaDocument | null,
  options: HookOptions,
  req: Parameters<CollectionBeforeDeleteHook>[0]['req']
): Promise<void> {
  const nextKeys = new Set(next ? identities(next, options).map(({ assetKey }) => assetKey) : [])
  const removed = identities(previous, options)
    .filter(({ assetKey }) => !nextKeys.has(assetKey))
    .sort((a, b) =>
      (sanityAssetHashFromId(a.assetId) ?? '').localeCompare(sanityAssetHashFromId(b.assetId) ?? '')
    )

  for (const identity of removed) {
    await scheduleSanityAssetCleanup(req.payload, req, identity)
  }
}

/** Check the write data before select and read access can hide the asset snapshot. */
export function createAssetAssociationGuard(options: HookOptions): CollectionBeforeChangeHook {
  return async ({ data, originalDoc, req }) => {
    const previous = originalDoc ? identities(originalDoc as SanityMediaDocument, options) : []
    const previousKeys = new Set(previous.map(({ assetKey }) => assetKey))
    const added = identities(data as SanityMediaDocument, options)
      .filter(({ assetKey }) => !previousKeys.has(assetKey))
      .sort((a, b) => a.assetId.localeCompare(b.assetId))
    for (const identity of added) await guardSanityAssetAssociation(req, identity)
    return data
  }
}

/** Enqueues prior file and poster assets transactionally; remote deletion happens after commit. */
export function createAssetCleanupAfterChangeHook(options: HookOptions): CollectionAfterChangeHook {
  return async ({ operation, previousDoc, doc, req }) => {
    if (operation !== 'update' || !previousDoc) return
    try {
      await enqueueRemovedAssets(
        previousDoc as SanityMediaDocument,
        doc as SanityMediaDocument,
        options,
        req
      )
    } catch (error) {
      req.payload.logger.error(
        { err: error, id: previousDoc.id },
        'Could not persist a Sanity asset cleanup record; reverting the Payload change.'
      )
      throw error
    }
  }
}

/** Enqueues file and poster assets before deleting the row, in the same Payload transaction. */
export function createAssetCleanupBeforeDeleteHook(
  collectionSlug: string,
  options: HookOptions
): CollectionBeforeDeleteHook {
  return async ({ id, req }) => {
    const doc = (await req.payload.findByID({
      collection: collectionSlug as never,
      depth: 0,
      id,
      overrideAccess: true,
      req,
    })) as SanityMediaDocument | null
    if (!doc) return

    try {
      await enqueueRemovedAssets(doc, null, options, req)
    } catch (error) {
      req.payload.logger.error(
        { err: error, id },
        'Could not persist a Sanity asset cleanup record; reverting the Payload deletion.'
      )
      throw error
    }
  }
}
