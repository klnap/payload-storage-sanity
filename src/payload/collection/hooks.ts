import type { CollectionConfig } from 'payload'
import type { SanityStorageUploadMaxSizeInput, SanityStoragePluginOptions } from '@/core/config'
import {
  createSanityMediaBeforeChangeHook,
  createSanityMediaEnsureCropSourceUrlBeforeOperationHook,
  createSanityMediaHydrateResponseAfterChangeHook,
  createSanityMediaPersistUpstreamBeforeChangeHook,
} from '@/payload/document'
import { captureSanitySnapshotRead } from '@/payload/document/read/afterReadHook'
import { verifyServerImageCrop } from '@/payload/document/write/serverImageCrop'
import {
  clearNativeMediaRestoreAfterOperation,
  markNativeMediaRestoreBeforeOperation,
} from '@/payload/internalRequestMarkers'
import { assertNativeUploadEditsSupported } from '@/payload/lifecycle/update/uploadEdits'
import { lockMediaRow } from '@/payload/lifecycle/asset-lock/assetRowLock'
import {
  createAssetAssociationGuard,
  createAssetCleanupAfterChangeHook,
  createAssetCleanupBeforeDeleteHook,
} from '@/payload/lifecycle/assetCleanup'
import {
  createMediaDedupeAfterOperationHook,
  createMediaDedupeBeforeChangeHook,
} from '@/payload/lifecycle/dedupe'
import {
  createMediaReferenceIntegrityBeforeDeleteHook,
  createSanityMediaBulkDeleteBeforeOperationHook,
  createSanityMediaDeleteAfterOperationHook,
} from '@/payload/lifecycle/delete'
import {
  createSanityMediaUploadMaxSizeBeforeChangeHook,
  createSanityUploadAfterChangeChain,
} from '@/payload/lifecycle/upload'
import { prepareVideoUploadMeasurement } from '@/payload/lifecycle/upload/videoUploadMeasurement'
import type { createPosterDraftHooks } from '@/payload/posters/posterDraftHooks'
import { readSyncTarget } from '@/payload/sync/writeSyncForAsset'

type Hooks = NonNullable<CollectionConfig['hooks']>
type AfterRead = NonNullable<Hooks['afterRead']>[number]
type BeforeRead = NonNullable<Hooks['beforeRead']>[number]
type BeforeOperation = NonNullable<Hooks['beforeOperation']>[number]
type AfterChange = NonNullable<Hooks['afterChange']>[number]
type PosterDraftHooks = ReturnType<typeof createPosterDraftHooks>

/** Native processing claims the media row lock before updates, so concurrent writes serialize. */
const lockNativeMediaRow: BeforeOperation = async ({ args, operation, req }) => {
  if (
    operation === 'update' &&
    'id' in args &&
    (typeof args.id === 'number' || typeof args.id === 'string') &&
    !(await lockMediaRow(req, args.id, readSyncTarget(req)?.tryLock))
  )
    throw new Error('Native processing requires a media row lock.')
  return args
}

export type UploadStageHooksInput = {
  mediaAfterRead: AfterRead
  cdnBaseUrl?: string
  nativeProcessing: boolean
  sharpConfigured: boolean
  serverCrop?: BeforeOperation
  posterDraft?: PosterDraftHooks
  pluginUploadMaxSize: SanityStoragePluginOptions['uploadMaxSize']
  collectionUploadMaxSize?: SanityStorageUploadMaxSizeInput
  localizedAltGroup: boolean
  slug: string
}

/** Read, operation, and change hooks that run on every configured media collection. */
export function uploadStageHooks(hooks: Hooks, input: UploadStageHooksInput): Hooks {
  const { slug, sharpConfigured, serverCrop, posterDraft } = input
  return {
    ...hooks,
    afterRead: [...(hooks.afterRead ?? []), input.mediaAfterRead],
    beforeRead: [...(hooks.beforeRead ?? []), captureSanitySnapshotRead as BeforeRead],
    beforeOperation: [
      markNativeMediaRestoreBeforeOperation,
      createSanityMediaBulkDeleteBeforeOperationHook(),
      ...(input.nativeProcessing ? [lockNativeMediaRow] : []),
      ...(sharpConfigured
        ? [
            createSanityMediaEnsureCropSourceUrlBeforeOperationHook({
              cdnBaseUrl: input.cdnBaseUrl,
            }),
          ]
        : []),
      ...(hooks.beforeOperation ?? []),
      ...(serverCrop ? [serverCrop] : []),
    ],
    beforeChange: [
      ...(posterDraft ? [prepareVideoUploadMeasurement, posterDraft.prepare] : []),
      ({ data, originalDoc, req }) => {
        verifyServerImageCrop(req, data)
        assertNativeUploadEditsSupported(req, sharpConfigured, { data, originalDoc })
      },
      createSanityMediaUploadMaxSizeBeforeChangeHook({
        plugin: input.pluginUploadMaxSize,
        collection: input.collectionUploadMaxSize,
      }),
      createSanityMediaBeforeChangeHook({ localizedAltGroup: input.localizedAltGroup }),
      ...(hooks.beforeChange ?? []),
      createSanityMediaPersistUpstreamBeforeChangeHook(slug, Boolean(serverCrop)),
    ],
    afterOperation: [...(hooks.afterOperation ?? []), clearNativeMediaRestoreAfterOperation],
  }
}

export function dedupeHooks(hooks: Hooks, slug: string): Hooks {
  return {
    ...hooks,
    beforeChange: [...(hooks.beforeChange ?? []), createMediaDedupeBeforeChangeHook(slug)],
    afterOperation: [...(hooks.afterOperation ?? []), createMediaDedupeAfterOperationHook(slug)],
  }
}

/** Blocks deleting a media row that other documents still reference. */
export function referenceGuardHooks(hooks: Hooks, slug: string): Hooks {
  return {
    ...hooks,
    beforeDelete: [
      createMediaReferenceIntegrityBeforeDeleteHook(slug),
      ...(hooks.beforeDelete ?? []),
    ],
    afterOperation: [...(hooks.afterOperation ?? []), createSanityMediaDeleteAfterOperationHook()],
  }
}

export function assetCleanupGuardHooks(
  hooks: Hooks,
  args: { slug: string; collectionSlugs: string[]; projectId: string; dataset: string }
): Hooks {
  const { slug, collectionSlugs, projectId, dataset } = args
  return {
    ...hooks,
    beforeChange: [
      ...(hooks.beforeChange ?? []),
      createAssetAssociationGuard({ collectionSlugs, projectId, dataset }),
    ],
    beforeDelete: [
      ...(hooks.beforeDelete ?? []),
      createAssetCleanupBeforeDeleteHook(slug, { collectionSlugs, projectId, dataset }),
    ],
  }
}

/**
 * Wraps the Payload cloud-storage afterChange hook, which the plugin appends last, in the
 * Sanity upload chain. A collection without afterChange hooks is left unchanged.
 */
export function uploadChainHooks(
  hooks: Hooks,
  args: {
    cdnBaseUrl?: string
    externalUploadHook?: AfterChange
    posterDraftHook?: AfterChange
  }
): Hooks {
  const afterChange = hooks.afterChange ?? []
  const cloudHook = afterChange.at(-1)
  if (!cloudHook) return hooks

  const chained = createSanityUploadAfterChangeChain({
    cloudHook,
    externalUploadHook: args.externalUploadHook,
    posterDraftHook: args.posterDraftHook,
    hydrateHook: createSanityMediaHydrateResponseAfterChangeHook({ cdnBaseUrl: args.cdnBaseUrl }),
  })
  return { ...hooks, afterChange: [...afterChange.slice(0, -1), chained] }
}

export function assetCleanupAfterChangeHooks(
  hooks: Hooks,
  args: { collectionSlugs: string[]; projectId: string; dataset: string }
): Hooks {
  return {
    ...hooks,
    afterChange: [...(hooks.afterChange ?? []), createAssetCleanupAfterChangeHook(args)],
  }
}
