import type { SanityClient } from '@sanity/client'
import type { CollectionAfterChangeHook, CollectionConfig, Field, UploadConfig } from 'payload'
import type {
  SanityStorageCollectionOptions,
  SanityStorageModeResolution,
  SanityStoragePluginOptions,
} from '@/core/config'
import {
  classifyUploadMediaKind,
  mergeUploadMaxSizeConfig,
  resolveCollectionAdmin,
  resolveUploadMaxSizeBytes,
} from '@/core/config'
import { SANITY_ADMIN_THUMBNAIL_WIDTH, sanityAdminThumbnail } from '@/features/media/cdn'
import {
  createSanityMediaAfterReadHook,
  createSanityMediaBeforeChangeHook,
  createSanityMediaEnsureCropSourceUrlBeforeOperationHook,
  createSanityMediaHydrateResponseAfterChangeHook,
  createSanityMediaPersistUpstreamBeforeChangeHook,
  createSanityMediaUrlFieldAfterReadHook,
  type SanityMediaDocument,
} from '@/features/media/document'
import {
  createServerImageCropHook,
  verifyServerImageCrop,
} from '@/features/media/document/write/serverImageCrop'
import {
  appendAfterReadToUrlField,
  collectionHasAltField,
  collectionHasTitleField,
  collectTopLevelFieldNames,
  finalizeSanityMediaCollectionFields,
  type LocaleLike,
  localizedAltGroupField,
  localizedTextField,
  MEDIA_ASSET_UPLOAD_IMPORT,
  MEDIA_ASSET_UPLOAD_NEXT_VIDEO_IMPORT,
  MEDIA_GALLERY_LIST_IMPORT,
  MEDIA_UPLOAD_BUSY_SHIELD_IMPORT,
  plainAltTextField,
  plainTitleField,
  resolveCollectionAltOptions,
} from '@/features/media/fields'
import {
  clearNativeMediaRestoreAfterOperation,
  markNativeMediaRestoreBeforeOperation,
} from '@/features/media/internalRequestMarkers'
import {
  createMediaDedupeAfterOperationHook,
  createMediaDedupeBeforeChangeHook,
} from '@/features/media/lifecycle/dedupe'
import {
  createMediaReferenceIntegrityBeforeDeleteHook,
  createSanityMediaBulkDeleteBeforeOperationHook,
  createSanityMediaDeleteAfterOperationHook,
} from '@/features/media/lifecycle/delete'
import { assertNativeUploadEditsSupported } from '@/features/media/lifecycle/update/uploadEdits'
import {
  createSanityMediaUploadMaxSizeBeforeChangeHook,
  createSanityUploadAfterChangeChain,
} from '@/features/media/lifecycle/upload'
import {
  presetUsesDefaultPopulate,
  resolvePopulateOptionsForCollection,
  sanityMediaDefaultPopulateSelect,
  sanityMediaForceSelect,
} from '@/features/media/populate'
import {
  createSanityVideoPosterEndpoint,
  SANITY_POSTER_MAX_SIZE_BYTES,
} from '@/features/media/upload-transport'
import { createSanityExternalUploadAfterChangeHook } from '@/features/media/upload-transport/finalizeExternalUpload'
import { createMediaUsageEndpoint } from '@/features/media/usage'

function mergeAfterReadHooks(
  collection: CollectionConfig,
  extraHooks: NonNullable<CollectionConfig['hooks']>['afterRead']
): CollectionConfig['hooks'] {
  return {
    ...collection.hooks,
    afterRead: [...(collection.hooks?.afterRead ?? []), ...(extraHooks ?? [])],
  }
}

function replaceCloudStorageAfterChangeWithUploadChain(
  collection: CollectionConfig,
  args: {
    cdnBaseUrl?: string
    externalUploadHook?: CollectionAfterChangeHook
  }
): CollectionConfig {
  const afterChange = collection.hooks?.afterChange ?? []
  if (afterChange.length === 0) {
    return collection
  }

  const cloudHook = afterChange[afterChange.length - 1]
  if (!cloudHook) {
    return collection
  }

  const userHooks = afterChange.slice(0, -1)
  const chained = createSanityUploadAfterChangeChain({
    cloudHook,
    externalUploadHook: args.externalUploadHook,
    hydrateHook: createSanityMediaHydrateResponseAfterChangeHook({ cdnBaseUrl: args.cdnBaseUrl }),
  })

  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      afterChange: [...userHooks, chained],
    },
  }
}

function mergeDedupeHooks(
  collection: CollectionConfig,
  collectionSlug: string
): CollectionConfig['hooks'] {
  return {
    ...collection.hooks,
    beforeChange: [
      ...(collection.hooks?.beforeChange ?? []),
      createMediaDedupeBeforeChangeHook(collectionSlug),
    ],
    afterOperation: [
      ...(collection.hooks?.afterOperation ?? []),
      createMediaDedupeAfterOperationHook(collectionSlug),
    ],
  }
}

function collectionUploadConfig(collection: CollectionConfig): UploadConfig {
  const upload = collection.upload
  if (upload != null && upload !== true && upload !== false) {
    return upload
  }
  return {}
}

export type ApplySanityMediaCollectionContext = {
  client?: SanityClient
  options: SanityStoragePluginOptions
  /** Enabled collections only; `false` entries are removed before this step. */
  collections: Record<string, true | SanityStorageCollectionOptions>
  configuredMediaSlugs: Set<string>
  localizationLocales: LocaleLike[]
  pluginAdmin: SanityStoragePluginOptions['admin']
  pluginUploadMaxSize: SanityStoragePluginOptions['uploadMaxSize']
  dedupeUploads: boolean
  preventDeleteWhenReferenced: boolean
  cloudStorageEnabled: boolean
  storageMode: SanityStorageModeResolution
  cdnBaseUrl?: string
  sharpConfigured: boolean
}

/** Applies Sanity storage fields, hooks, upload config, and lifecycle guards to one media collection. */
export function applySanityStorageToMediaCollection(
  collection: CollectionConfig,
  ctx: ApplySanityMediaCollectionContext
): CollectionConfig {
  const slug = collection.slug
  let nextCollection: CollectionConfig = collection

  const {
    options,
    collections,
    configuredMediaSlugs,
    localizationLocales,
    pluginAdmin,
    pluginUploadMaxSize,
    dedupeUploads,
    preventDeleteWhenReferenced,
    cloudStorageEnabled,
    storageMode,
    cdnBaseUrl,
    sharpConfigured,
  } = ctx

  if (configuredMediaSlugs.has(slug) && collection.upload) {
    const collOptions = collections[slug]
    if (collOptions === undefined) {
      throw new Error(`Missing storage options for configured media collection "${slug}".`)
    }
    const collectionUploadMaxSize = collOptions === true ? undefined : collOptions.uploadMaxSize
    const collectionAdmin = resolveCollectionAdmin(pluginAdmin, collOptions)
    const altOptions = resolveCollectionAltOptions(collOptions)
    const uploadConfig = collectionUploadConfig(collection)
    const populateResolved = resolvePopulateOptionsForCollection(options, slug)
    const serverCrop =
      !sharpConfigured && cloudStorageEnabled && storageMode.mode === 'full'
        ? createServerImageCropHook({
            projectId: options.projectId,
            dataset: options.dataset,
            maxSizeBytes: resolveUploadMaxSizeBytes(
              'image',
              mergeUploadMaxSizeConfig(pluginUploadMaxSize, collectionUploadMaxSize)
            ),
          })
        : undefined

    const collectionEndpoints = Array.isArray(nextCollection.endpoints)
      ? nextCollection.endpoints
      : []
    const posterEndpoint =
      ctx.client && cloudStorageEnabled && storageMode.mode === 'full'
        ? createSanityVideoPosterEndpoint({
            cdnBaseUrl,
            client: ctx.client,
            collectionSlug: slug,
            dataset: options.dataset,
            folder: collOptions === true ? undefined : collOptions.folder,
            folders: options.folders,
            maxSizeBytes:
              resolveUploadMaxSizeBytes(
                'image',
                mergeUploadMaxSizeConfig(pluginUploadMaxSize, collectionUploadMaxSize)
              ) ?? SANITY_POSTER_MAX_SIZE_BYTES,
            projectId: options.projectId,
            transport: options.upload?.transport,
          })
        : null

    const upload: UploadConfig = {
      ...uploadConfig,
      disableLocalStorage: collOptions === true ? true : (collOptions.disableLocalStorage ?? true),
      // Payload treats even an empty imageSizes array as enabled and warns when
      // Sharp is absent. The plugin does not generate Payload image sizes; when
      // the host has Sharp, keep the empty override to suppress configured
      // sizes. Without Sharp, omit the property entirely so ordinary uploads
      // do not advertise a native resize path that cannot run.
      ...(sharpConfigured ? { imageSizes: [] } : { imageSizes: undefined }),
      crop: uploadConfig.crop ?? true,
      focalPoint: uploadConfig.focalPoint ?? true,
      hideRemoveFile: uploadConfig.hideRemoveFile ?? false,
      displayPreview: uploadConfig.displayPreview ?? true,
      adminThumbnail:
        uploadConfig.adminThumbnail ??
        (({ doc }) =>
          sanityAdminThumbnail(doc as SanityMediaDocument, {
            cdnBaseUrl,
            width: SANITY_ADMIN_THUMBNAIL_WIDTH,
          })),
    }

    const userFieldNames = new Set(collectTopLevelFieldNames(collection.fields ?? []))
    const existingFields = nextCollection.fields ?? []
    const altFields: Field[] = []

    if (altOptions.enabled) {
      if (collectionHasAltField(existingFields)) {
        if (process.env.NODE_ENV !== 'production') {
          // biome-ignore lint/suspicious/noConsole: development-only collection configuration warning
          console.warn(
            `[@klnap/payload-storage-sanity] collections.${slug}.alt.enabled but the collection already has an "alt" field; skipping alt injection.`
          )
        }
      } else if (localizationLocales.length === 0) {
        altFields.push(
          plainAltTextField({
            required: altOptions.required,
          })
        )
      } else {
        altFields.push(
          localizedAltGroupField(localizationLocales, {
            required: altOptions.required,
          })
        )
      }
    }

    const localizedFields = collOptions === true ? [] : (collOptions.localizedFields ?? [])
    if (localizedFields.length > 0 && localizationLocales.length === 0) {
      throw new Error(
        `payload-storage-sanity: collections.${slug}.localizedFields requires Payload localization with at least one locale`
      )
    }

    const localizedNames = new Set<string>()
    const reservedNames = new Set([
      ...userFieldNames,
      'alt',
      'title',
      'sanity',
      'sync',
      'mediaReferences',
      'mediaMetadataInspector',
      '_objectKey',
    ])
    for (const localizedField of localizedFields) {
      if (reservedNames.has(localizedField.name) || localizedNames.has(localizedField.name)) {
        throw new Error(
          `payload-storage-sanity: collections.${slug}.localizedFields field "${localizedField.name}" conflicts with an existing or plugin-managed field`
        )
      }
      localizedNames.add(localizedField.name)
      altFields.push(localizedTextField(localizedField, localizationLocales))
    }

    // The asset title is on by default; a collection that defines its own `title` keeps it.
    const titleInput = !collectionHasTitleField(existingFields)
    if (titleInput) altFields.push(plainTitleField())

    const localizedAltGroup =
      altOptions.enabled && localizationLocales.length > 0 && !collectionHasAltField(existingFields)

    const mediaAfterRead = createSanityMediaAfterReadHook({
      collectionSlug: slug,
      cdnBaseUrl,
      resolvedPreset: populateResolved.preset,
      localPopulate: populateResolved.localPopulate,
      localizedAltGroup,
    })

    const mediaUrlFieldAfterRead = createSanityMediaUrlFieldAfterReadHook({ cdnBaseUrl })

    const usesDefaultPopulate = presetUsesDefaultPopulate(populateResolved.preset)

    const existingListComponent = nextCollection.admin?.components?.views?.list?.Component
    const existingEditComponents = nextCollection.admin?.components?.edit
    const uploadBusyShieldControls = collectionAdmin.uploadBusyShield
      ? [...(existingEditComponents?.beforeDocumentControls ?? []), MEDIA_UPLOAD_BUSY_SHIELD_IMPORT]
      : existingEditComponents?.beforeDocumentControls

    nextCollection = {
      ...nextCollection,
      defaultPopulate: usesDefaultPopulate ? sanityMediaDefaultPopulateSelect() : undefined,
      forceSelect: sanityMediaForceSelect(populateResolved.preset),
      endpoints: [
        ...collectionEndpoints,
        createMediaUsageEndpoint({ mediaCollectionSlug: slug }),
        ...(posterEndpoint ? [posterEndpoint] : []),
      ],
      admin: {
        ...nextCollection.admin,
        disableCopyToLocale: nextCollection.admin?.disableCopyToLocale ?? true,
        useAsTitle: nextCollection.admin?.useAsTitle ?? 'id',
        defaultColumns: nextCollection.admin?.defaultColumns ?? ['filename', 'id', 'updatedAt'],
        components: {
          ...nextCollection.admin?.components,
          ...(collectionAdmin.gallery && !existingListComponent
            ? {
                views: {
                  ...nextCollection.admin?.components?.views,
                  list: {
                    ...nextCollection.admin?.components?.views?.list,
                    Component: {
                      path: MEDIA_GALLERY_LIST_IMPORT,
                      clientProps: {
                        hasCustomDocumentLinks: Boolean(nextCollection.admin?.formatDocURL),
                        ...(cdnBaseUrl ? { cdnBaseUrl } : {}),
                      },
                    },
                  },
                },
              }
            : undefined),
          edit: {
            ...existingEditComponents,
            Upload: existingEditComponents?.Upload ?? {
              path:
                collectionAdmin.videoPlayer === 'next-video'
                  ? MEDIA_ASSET_UPLOAD_NEXT_VIDEO_IMPORT
                  : MEDIA_ASSET_UPLOAD_IMPORT,
              clientProps: { ...(cdnBaseUrl ? { cdnBaseUrl } : {}), titleInput },
            },
            ...(uploadBusyShieldControls
              ? { beforeDocumentControls: uploadBusyShieldControls }
              : undefined),
          },
        },
      },
      fields: appendAfterReadToUrlField(
        finalizeSanityMediaCollectionFields([...existingFields, ...altFields], userFieldNames),
        mediaUrlFieldAfterRead
      ),
      upload,
      hooks: mergeAfterReadHooks(nextCollection, [mediaAfterRead]),
    }

    nextCollection = {
      ...nextCollection,
      hooks: {
        ...nextCollection.hooks,
        beforeOperation: [
          markNativeMediaRestoreBeforeOperation,
          createSanityMediaBulkDeleteBeforeOperationHook(),
          ...(sharpConfigured
            ? [createSanityMediaEnsureCropSourceUrlBeforeOperationHook({ cdnBaseUrl })]
            : []),
          ...(nextCollection.hooks?.beforeOperation ?? []),
          ...(serverCrop ? [serverCrop] : []),
        ],
        beforeChange: [
          ({ data, originalDoc, req }) => {
            verifyServerImageCrop(req, data)
            assertNativeUploadEditsSupported(req, sharpConfigured, { data, originalDoc })
          },
          createSanityMediaUploadMaxSizeBeforeChangeHook({
            plugin: pluginUploadMaxSize,
            collection: collectionUploadMaxSize,
          }),
          createSanityMediaBeforeChangeHook({ localizedAltGroup }),
          ...(nextCollection.hooks?.beforeChange ?? []),
          createSanityMediaPersistUpstreamBeforeChangeHook(slug, Boolean(serverCrop)),
        ],
        afterOperation: [
          ...(nextCollection.hooks?.afterOperation ?? []),
          clearNativeMediaRestoreAfterOperation,
        ],
      },
    }
  }

  if (dedupeUploads && cloudStorageEnabled && configuredMediaSlugs.has(slug) && collection.upload) {
    nextCollection = {
      ...nextCollection,
      hooks: mergeDedupeHooks(nextCollection, slug),
    }
  }

  if (configuredMediaSlugs.has(slug) && collection.upload) {
    const collConfig = collections[slug]
    if (!collConfig) {
      throw new Error(`Missing storage options for configured media collection "${slug}".`)
    }
    const shouldGuardReferenceIntegrity =
      typeof collConfig === 'object' && collConfig.preventDeleteWhenReferenced !== undefined
        ? collConfig.preventDeleteWhenReferenced
        : preventDeleteWhenReferenced

    if (shouldGuardReferenceIntegrity) {
      nextCollection = {
        ...nextCollection,
        hooks: {
          ...nextCollection.hooks,
          beforeDelete: [
            createMediaReferenceIntegrityBeforeDeleteHook(slug),
            ...(nextCollection.hooks?.beforeDelete ?? []),
          ],
          afterOperation: [
            ...(nextCollection.hooks?.afterOperation ?? []),
            createSanityMediaDeleteAfterOperationHook(),
          ],
        },
      }
    }
    if (cloudStorageEnabled) {
      if (storageMode.mode === 'full') {
        nextCollection = replaceCloudStorageAfterChangeWithUploadChain(nextCollection, {
          cdnBaseUrl,
          ...(options.upload?.transport && ctx.client
            ? {
                externalUploadHook: createSanityExternalUploadAfterChangeHook({
                  cdnBaseUrl,
                  client: ctx.client,
                  dataset: options.dataset,
                  dedupeUploads,
                  folder: collConfig === true ? undefined : collConfig.folder,
                  folders: options.folders,
                  maxSizeFor: (mimeType, filename) =>
                    resolveUploadMaxSizeBytes(
                      classifyUploadMediaKind(mimeType, filename),
                      mergeUploadMaxSizeConfig(
                        pluginUploadMaxSize,
                        collConfig === true ? undefined : collConfig.uploadMaxSize
                      )
                    ),
                  projectId: options.projectId,
                  transport: options.upload.transport,
                }),
              }
            : undefined),
        })
      }
    }
  }

  return nextCollection
}
