import type { SanityClient } from '@sanity/client'
import type {
  CollectionAfterChangeHook,
  CollectionConfig,
  Endpoint,
  Field,
  UploadConfig,
} from 'payload'
import { SANITY_ADMIN_THUMBNAIL_WIDTH, sanityAdminThumbnail } from '@/assets/delivery'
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
import type {
  ResolvedImageOptimization,
  ResolvedVideoOptimization,
} from '@/core/config/assetOptimization'
import type { SanityUsageAccess } from '@/core/config/usageAccess'
import { POSTER_DRAFT_FIELD, VIDEO_UPLOAD_MEASUREMENT_FIELD } from '@/core/contracts'
import type { ProcessingMode } from '@/core/processing/options'
import {
  createSanityMediaAfterReadHook,
  createSanityMediaBeforeChangeHook,
  createSanityMediaEnsureCropSourceUrlBeforeOperationHook,
  createSanityMediaHydrateResponseAfterChangeHook,
  createSanityMediaPersistUpstreamBeforeChangeHook,
  createSanityMediaUrlFieldAfterReadHook,
  type SanityMediaDocument,
} from '@/payload/document'
import { captureSanitySnapshotRead } from '@/payload/document/read/afterReadHook'
import {
  createServerImageCropHook,
  verifyServerImageCrop,
} from '@/payload/document/write/serverImageCrop'
import { createSanityVideoPosterEndpoint } from '@/payload/endpoints/posterEndpoint'
import { createVideoSourceEndpoint } from '@/payload/endpoints/videoSourceEndpoint'
import {
  ASSET_UPLOAD_IMPORT,
  ASSET_UPLOAD_NEXT_VIDEO_IMPORT,
  appendAfterReadToUrlField,
  collectionHasAltField,
  collectionHasTitleField,
  collectTopLevelFieldNames,
  finalizeSanityMediaCollectionFields,
  type LocaleLike,
  localizedAltGroupField,
  localizedTextField,
  MEDIA_GALLERY_LIST_IMPORT,
  MEDIA_UPLOAD_BUSY_SHIELD_IMPORT,
  plainAltTextField,
  plainTitleField,
  resolveCollectionAltOptions,
  SANITY_USAGE_ACTION_IMPORT,
} from '@/payload/fields'
import {
  clearNativeMediaRestoreAfterOperation,
  markNativeMediaRestoreBeforeOperation,
} from '@/payload/internalRequestMarkers'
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
import { assertNativeUploadEditsSupported } from '@/payload/lifecycle/update/uploadEdits'
import {
  createSanityMediaUploadMaxSizeBeforeChangeHook,
  createSanityUploadAfterChangeChain,
} from '@/payload/lifecycle/upload'
import { prepareVideoUploadMeasurement } from '@/payload/lifecycle/upload/videoUploadMeasurement'
import {
  presetUsesDefaultPopulate,
  resolvePopulateOptionsForCollection,
  sanityMediaDefaultPopulateSelect,
  sanityMediaForceSelect,
} from '@/payload/populate'
import { createPosterDraftHooks } from '@/payload/posters/posterDraftHooks'
import { readSyncTarget } from '@/payload/sync/writeSyncForAsset'
import { SANITY_POSTER_MAX_SIZE_BYTES } from '@/payload/upload-transport'
import { createSanityExternalUploadAfterChangeHook } from '@/payload/upload-transport/finalizeExternalUpload'
import { createMediaUsageEndpoint } from '@/payload/usage'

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
    posterDraftHook?: CollectionAfterChangeHook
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
    posterDraftHook: args.posterDraftHook,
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
  usageAccess?: SanityUsageAccess
  registerEndpoint: (endpoint: Endpoint) => void
  localizationLocales: LocaleLike[]
  pluginAdmin: SanityStoragePluginOptions['admin']
  imageOptimization?: ResolvedImageOptimization
  videoOptimization: ResolvedVideoOptimization
  internalUploadMaxBytes?: number
  pluginUploadMaxSize: SanityStoragePluginOptions['uploadMaxSize']
  dedupeUploads: boolean
  preventDeleteWhenReferenced: boolean
  cloudStorageEnabled: boolean
  storageMode: SanityStorageModeResolution
  cdnBaseUrl?: string
  sharpConfigured: boolean
  assetCleanupEnabled: boolean
  nativeProcessing?: Record<'image' | 'video', ProcessingMode>
  projectId: string
  dataset: string
  mongo?: boolean
}

/** Applies Sanity storage fields, hooks, upload config, and lifecycle guards to one media collection. */
export function applySanityStorageToAssetCollection(
  collection: CollectionConfig,
  ctx: ApplySanityMediaCollectionContext
): CollectionConfig {
  const slug = collection.slug
  let nextCollection: CollectionConfig = collection
  let posterDraftHooks: ReturnType<typeof createPosterDraftHooks> | undefined

  const {
    options,
    collections,
    configuredMediaSlugs,
    usageAccess,
    registerEndpoint,
    localizationLocales,
    pluginAdmin,
    imageOptimization,
    videoOptimization,
    internalUploadMaxBytes,
    pluginUploadMaxSize,
    dedupeUploads,
    preventDeleteWhenReferenced,
    cloudStorageEnabled,
    storageMode,
    cdnBaseUrl,
    sharpConfigured,
    assetCleanupEnabled,
    projectId,
    dataset,
  } = ctx

  if (configuredMediaSlugs.has(slug) && collection.upload) {
    const collOptions = collections[slug]
    if (collOptions === undefined) {
      throw new Error(`Missing storage options for configured media collection "${slug}".`)
    }
    const collectionUploadMaxSize = collOptions === true ? undefined : collOptions.uploadMaxSize
    const maxSizes = mergeUploadMaxSizeConfig(pluginUploadMaxSize, collectionUploadMaxSize)
    const imageMaxOutputBytes = Math.min(
      internalUploadMaxBytes ?? Infinity,
      resolveUploadMaxSizeBytes('image', maxSizes) ?? Infinity
    )
    const videoMaxOutputBytes = Math.min(
      internalUploadMaxBytes ?? Infinity,
      resolveUploadMaxSizeBytes('video', maxSizes) ?? Infinity
    )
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

    const videoSourceEndpoint =
      cloudStorageEnabled && storageMode.mode === 'full'
        ? createVideoSourceEndpoint({
            collection: slug,
            projectId: options.projectId,
            dataset: options.dataset,
            cdnBaseUrl,
          })
        : null
    const posterOptions =
      ctx.client && cloudStorageEnabled && storageMode.mode === 'full'
        ? {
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
          }
        : null
    const posterEndpoint = posterOptions ? createSanityVideoPosterEndpoint(posterOptions) : null
    if (posterOptions) posterDraftHooks = createPosterDraftHooks(posterOptions)

    const registerMediaEndpoint = (endpoint: Endpoint) => {
      registerEndpoint({
        ...endpoint,
        handler: (req) => {
          // Payload only adds the collection parameter for collection-mounted routes.
          req.routeParams = { ...req.routeParams, collection: slug }
          return endpoint.handler(req)
        },
      })
    }
    registerMediaEndpoint(createMediaUsageEndpoint({ mediaCollectionSlug: slug }))
    if (videoSourceEndpoint) registerMediaEndpoint(videoSourceEndpoint)
    if (posterEndpoint) registerMediaEndpoint(posterEndpoint)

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
    for (const name of ['poster']) {
      if (userFieldNames.has(name)) {
        throw new Error(`The "${name}" field is reserved by Sanity media collection "${slug}".`)
      }
    }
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
      'poster',
      'sync',
      'mediaReferences',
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
    const titleInput =
      collectionAdmin.titleInput !== false && !collectionHasTitleField(existingFields)
    if (titleInput) altFields.push(plainTitleField())

    const localizedAltGroup =
      altOptions.enabled && localizationLocales.length > 0 && !collectionHasAltField(existingFields)

    const mediaAfterRead = createSanityMediaAfterReadHook({
      collectionSlug: slug,
      cdnBaseUrl,
      resolvedPreset: populateResolved.preset,
      localPopulate: populateResolved.localPopulate,
      includeImageDetails: populateResolved.includeImageDetails,
      localizedAltGroup,
      useVideoPosterThumbnail: uploadConfig.adminThumbnail == null,
    })

    const mediaUrlFieldAfterRead = createSanityMediaUrlFieldAfterReadHook({ cdnBaseUrl })

    const usesDefaultPopulate = presetUsesDefaultPopulate(populateResolved.preset)

    const existingList = nextCollection.admin?.components?.views?.list
    const galleryEnabled = collectionAdmin.gallery && !existingList?.Component
    const usageToolbarEnabled = Boolean(usageAccess && !existingList?.Component)
    const existingEditComponents = nextCollection.admin?.components?.edit
    if (posterDraftHooks && userFieldNames.has(POSTER_DRAFT_FIELD)) {
      throw new Error(`payload-storage-sanity: reserved poster draft field conflicts on "${slug}"`)
    }
    if (posterDraftHooks && userFieldNames.has(VIDEO_UPLOAD_MEASUREMENT_FIELD)) {
      throw new Error(
        `payload-storage-sanity: reserved video measurement field conflicts on "${slug}"`
      )
    }
    const uploadBusyShieldControls = collectionAdmin.uploadBusyShield
      ? [...(existingEditComponents?.beforeDocumentControls ?? []), MEDIA_UPLOAD_BUSY_SHIELD_IMPORT]
      : existingEditComponents?.beforeDocumentControls

    nextCollection = {
      ...nextCollection,
      defaultPopulate: usesDefaultPopulate
        ? sanityMediaDefaultPopulateSelect()
        : nextCollection.defaultPopulate,
      forceSelect: { ...sanityMediaForceSelect, ...nextCollection.forceSelect },
      admin: {
        ...nextCollection.admin,
        disableCopyToLocale: nextCollection.admin?.disableCopyToLocale ?? true,
        useAsTitle: nextCollection.admin?.useAsTitle ?? 'id',
        defaultColumns: nextCollection.admin?.defaultColumns ?? ['filename', 'id', 'updatedAt'],
        components: {
          ...nextCollection.admin?.components,
          ...(galleryEnabled || usageToolbarEnabled
            ? {
                views: {
                  ...nextCollection.admin?.components?.views,
                  list: {
                    ...existingList,
                    ...(usageToolbarEnabled && {
                      actions: [
                        ...(existingList?.actions ?? []),
                        {
                          path: SANITY_USAGE_ACTION_IMPORT,
                          serverProps: { access: usageAccess, projectId: options.projectId },
                        },
                      ],
                    }),
                    Component: {
                      path: MEDIA_GALLERY_LIST_IMPORT,
                      clientProps: {
                        gallery: galleryEnabled,
                        hasCustomDocumentLinks: Boolean(nextCollection.admin?.formatDocURL),
                        mongo: ctx.mongo,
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
                  ? ASSET_UPLOAD_NEXT_VIDEO_IMPORT
                  : ASSET_UPLOAD_IMPORT,
              clientProps: {
                ...(cdnBaseUrl ? { cdnBaseUrl } : {}),
                deferLocalImageCrop: sharpConfigured,
                filenameTitleFallback:
                  nextCollection.admin?.useAsTitle == null ||
                  nextCollection.admin.useAsTitle === 'title',
                serveVideoSource: Boolean(videoSourceEndpoint),
                savePosterWithDocument: Boolean(posterDraftHooks),
                titleInput,
                imageOptimization: imageOptimization ?? false,
                processing: ctx.nativeProcessing,
                ...(Number.isFinite(imageMaxOutputBytes) && { imageMaxOutputBytes }),
                videoOptimization: posterDraftHooks ? videoOptimization : false,
                ...(Number.isFinite(videoMaxOutputBytes) && { videoMaxOutputBytes }),
              },
            },
            ...(uploadBusyShieldControls
              ? { beforeDocumentControls: uploadBusyShieldControls }
              : undefined),
          },
        },
      },
      fields: appendAfterReadToUrlField(
        finalizeSanityMediaCollectionFields(
          [
            ...existingFields,
            ...altFields,
            ...(posterDraftHooks
              ? [
                  {
                    name: POSTER_DRAFT_FIELD,
                    type: 'json' as const,
                    virtual: true,
                    admin: { hidden: true },
                  },
                  {
                    name: VIDEO_UPLOAD_MEASUREMENT_FIELD,
                    type: 'json' as const,
                    virtual: true,
                    admin: { hidden: true },
                  },
                ]
              : []),
          ],
          userFieldNames,
          true
        ),
        mediaUrlFieldAfterRead
      ),
      upload,
      hooks: mergeAfterReadHooks(nextCollection, [mediaAfterRead]),
    }

    nextCollection = {
      ...nextCollection,
      hooks: {
        ...nextCollection.hooks,
        beforeRead: [...(nextCollection.hooks?.beforeRead ?? []), captureSanitySnapshotRead],
        beforeOperation: [
          markNativeMediaRestoreBeforeOperation,
          createSanityMediaBulkDeleteBeforeOperationHook(),
          ...(ctx.nativeProcessing
            ? [
                async ({
                  args,
                  operation,
                  req,
                }: Parameters<import('payload').CollectionBeforeOperationHook>[0]) => {
                  if (
                    operation === 'update' &&
                    'id' in args &&
                    (typeof args.id === 'number' || typeof args.id === 'string') &&
                    !(await lockMediaRow(req, args.id, readSyncTarget(req)?.tryLock))
                  )
                    throw new Error('Native processing requires a media row lock.')
                  return args
                },
              ]
            : []),
          ...(sharpConfigured
            ? [createSanityMediaEnsureCropSourceUrlBeforeOperationHook({ cdnBaseUrl })]
            : []),
          ...(nextCollection.hooks?.beforeOperation ?? []),
          ...(serverCrop ? [serverCrop] : []),
        ],
        beforeChange: [
          ...(posterDraftHooks ? [prepareVideoUploadMeasurement, posterDraftHooks.prepare] : []),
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
    if (assetCleanupEnabled) {
      nextCollection = {
        ...nextCollection,
        hooks: {
          ...nextCollection.hooks,
          beforeChange: [
            ...(nextCollection.hooks?.beforeChange ?? []),
            createAssetAssociationGuard({
              collectionSlugs: [...configuredMediaSlugs],
              projectId,
              dataset,
            }),
          ],
          beforeDelete: [
            ...(nextCollection.hooks?.beforeDelete ?? []),
            createAssetCleanupBeforeDeleteHook(slug, {
              collectionSlugs: [...configuredMediaSlugs],
              projectId,
              dataset,
            }),
          ],
        },
      }
    }
    if (cloudStorageEnabled) {
      if (storageMode.mode === 'full') {
        nextCollection = replaceCloudStorageAfterChangeWithUploadChain(nextCollection, {
          cdnBaseUrl,
          posterDraftHook: posterDraftHooks?.finalize,
          ...((options.upload?.transport || ctx.nativeProcessing) && ctx.client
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
                  transport: options.upload?.transport,
                  nativeProcessing: Boolean(ctx.nativeProcessing),
                }),
              }
            : undefined),
        })
      }
    }
  }

  if (
    assetCleanupEnabled &&
    cloudStorageEnabled &&
    storageMode.mode === 'full' &&
    configuredMediaSlugs.has(slug) &&
    collection.upload
  ) {
    nextCollection = {
      ...nextCollection,
      hooks: {
        ...nextCollection.hooks,
        afterChange: [
          ...(nextCollection.hooks?.afterChange ?? []),
          createAssetCleanupAfterChangeHook({
            collectionSlugs: [...configuredMediaSlugs],
            projectId,
            dataset,
          }),
        ],
      },
    }
  }

  return nextCollection
}
