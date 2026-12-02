import type { CollectionAfterChangeHook } from 'payload'
import { isDraftUpdate } from '@/payload/document/draftStatus'

export type SanityUploadAfterChangeChainArgs = {
  cloudHook: CollectionAfterChangeHook
  externalUploadHook?: CollectionAfterChangeHook
  posterDraftHook?: CollectionAfterChangeHook
  hydrateHook: CollectionAfterChangeHook
}

/**
 * Runs external finalization, generated-size uploads, then response hydration.
 */
export function createSanityUploadAfterChangeChain({
  cloudHook,
  externalUploadHook,
  posterDraftHook,
  hydrateHook,
}: SanityUploadAfterChangeChainArgs): CollectionAfterChangeHook {
  return async (args) => {
    const externalDoc = await externalUploadHook?.(args)
    const cloudInput = externalDoc ?? args.doc
    const cloudDoc =
      (await cloudHook(externalDoc ? { ...args, doc: externalDoc } : args)) ?? cloudInput
    let doc = cloudDoc
    if (cloudDoc !== cloudInput && typeof cloudDoc.updatedAt === 'string') {
      // Cloud storage persists metadata in a second update but returns the old timestamp.
      const saved = await args.req.payload.findByID({
        collection: args.collection.slug,
        depth: 0,
        draft: isDraftUpdate(cloudDoc._status, args.req),
        id: cloudDoc.id,
        overrideAccess: true,
        req: args.req,
        select: { updatedAt: true },
      })
      doc = { ...cloudDoc, updatedAt: saved.updatedAt ?? cloudDoc.updatedAt }
    }
    const withPoster = (await posterDraftHook?.({ ...args, doc })) ?? doc
    return (await hydrateHook({ ...args, doc: withPoster })) ?? withPoster
  }
}
