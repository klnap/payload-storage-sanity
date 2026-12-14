import type { SanityClient } from '@sanity/client'
import type { CollectionConfig, Endpoint, UploadConfig } from 'payload'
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
import type { ProcessingMode } from '@/core/processing/options'
import { mediaAdmin } from '@/payload/collection/admin'
import { buildMediaFields, hostFieldNames } from '@/payload/collection/fields'
import {
  assetCleanupAfterChangeHooks,
  assetCleanupGuardHooks,
  dedupeHooks,
  referenceGuardHooks,
  uploadChainHooks,
  uploadStageHooks,
} from '@/payload/collection/hooks'
import {
  createSanityMediaAfterReadHook,
  createSanityMediaUrlFieldAfterReadHook,
  type SanityMediaDocument,
} from '@/payload/document'
import { createServerImageCropHook } from '@/payload/document/write/serverImageCrop'
import { createSanityVideoPosterEndpoint } from '@/payload/endpoints/posterEndpoint'
import { createVideoSourceEndpoint } from '@/payload/endpoints/videoSourceEndpoint'
import {
  appendAfterReadToUrlField,
  collectionHasTitleField,
  type LocaleLike,
  resolveCollectionAltOptions,
} from '@/payload/fields'
import {
  presetUsesDefaultPopulate,
  resolvePopulateOptionsForCollection,
  sanityMediaDefaultPopulateSelect,
  sanityMediaForceSelect,
} from '@/payload/populate'
import { createPosterDraftHooks } from '@/payload/posters/posterDraftHooks'
import { SANITY_POSTER_MAX_SIZE_BYTES } from '@/payload/upload-transport'
import { createSanityExternalUploadAfterChangeHook } from '@/payload/upload-transport/finalizeExternalUpload'
import { createMediaUsageEndpoint } from '@/payload/usage'

function collectionUploadConfig(collection: CollectionConfig): UploadConfig {
  const upload = collection.upload
  if (upload != null && upload !== true && upload !== false) {
    return upload
  }
  return {}
}

/** Sharp-aware upload defaults; an empty `imageSizes` suppresses configured sizes only when Sharp is present. */
function mediaUploadConfig(
  uploadConfig: UploadConfig,
  input: { disableLocalStorage: boolean; sharpConfigured: boolean; cdnBaseUrl?: string }
): UploadConfig {
  return {
    ...uploadConfig,
    disableLocalStorage: input.disableLocalStorage,
    // Payload treats even an empty imageSizes array as enabled and warns when
    // Sharp is absent. The plugin does not generate Payload image sizes; when
    // the host has Sharp, keep the empty override to suppress configured
    // sizes. Without Sharp, omit the property entirely so ordinary uploads
    // do not advertise a native resize path that cannot run.
    ...(input.sharpConfigured ? { imageSizes: [] } : { imageSizes: undefined }),
    crop: uploadConfig.crop ?? true,
    focalPoint: uploadConfig.focalPoint ?? true,
    hideRemoveFile: uploadConfig.hideRemoveFile ?? false,
    displayPreview: uploadConfig.displayPreview ?? true,
    adminThumbnail:
      uploadConfig.adminThumbnail ??
      (({ doc }) =>
        sanityAdminThumbnail(doc as SanityMediaDocument, {
          cdnBaseUrl: input.cdnBaseUrl,
          width: SANITY_ADMIN_THUMBNAIL_WIDTH,
        })),
  }
}

/** Payload only adds the collection parameter for collection-mounted routes. */
function scopeEndpointToCollection(slug: string, endpoint: Endpoint): Endpoint {
  return {
    ...endpoint,
    handler: (req) => {
      req.routeParams = { ...req.routeParams, collection: slug }
      return endpoint.handler(req)
    },
  }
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
  if (!ctx.configuredMediaSlugs.has(slug) || !collection.upload) return collection

  const collOptions = ctx.collections[slug]
  if (collOptions === undefined) {
    throw new Error(`Missing storage options for configured media collection "${slug}".`)
  }

  const { options, cdnBaseUrl, sharpConfigured, pluginUploadMaxSize } = ctx
  const settings: SanityStorageCollectionOptions = collOptions === true ? {} : collOptions
  const fullCloud = ctx.cloudStorageEnabled && ctx.storageMode.mode === 'full'
  const maxSizes = mergeUploadMaxSizeConfig(pluginUploadMaxSize, settings.uploadMaxSize)
  const imageMaxBytes = resolveUploadMaxSizeBytes('image', maxSizes)
  const videoMaxBytes = resolveUploadMaxSizeBytes('video', maxSizes)
  const internalMax = ctx.internalUploadMaxBytes ?? Infinity
  const imageMaxOutputBytes = Math.min(internalMax, imageMaxBytes ?? Infinity)
  const videoMaxOutputBytes = Math.min(internalMax, videoMaxBytes ?? Infinity)
  const collectionAdmin = resolveCollectionAdmin(ctx.pluginAdmin, collOptions)
  const alt = resolveCollectionAltOptions(collOptions)
  const uploadConfig = collectionUploadConfig(collection)
  const populate = resolvePopulateOptionsForCollection(options, slug)
  const hostFields = collection.fields ?? []
  const userFieldNames = hostFieldNames(slug, hostFields)
  const titleInput = collectionAdmin.titleInput !== false && !collectionHasTitleField(hostFields)

  const serverCrop =
    !sharpConfigured && fullCloud
      ? createServerImageCropHook({
          projectId: options.projectId,
          dataset: options.dataset,
          maxSizeBytes: imageMaxBytes,
        })
      : undefined
  const videoSourceEndpoint = fullCloud
    ? createVideoSourceEndpoint({
        collection: slug,
        projectId: options.projectId,
        dataset: options.dataset,
        cdnBaseUrl,
      })
    : null
  const posterOptions =
    ctx.client && fullCloud
      ? {
          cdnBaseUrl,
          client: ctx.client,
          collectionSlug: slug,
          dataset: options.dataset,
          folder: settings.folder,
          folders: options.folders,
          maxSizeBytes: imageMaxBytes ?? SANITY_POSTER_MAX_SIZE_BYTES,
          projectId: options.projectId,
          transport: options.upload?.transport,
        }
      : null
  const posterDraft = posterOptions ? createPosterDraftHooks(posterOptions) : undefined
  const posterEndpoint = posterOptions ? createSanityVideoPosterEndpoint(posterOptions) : null

  const { fields, localizedAltGroup } = buildMediaFields({
    slug,
    fields: hostFields,
    userFieldNames,
    alt,
    titleInput,
    localizedFields: settings.localizedFields ?? [],
    localizationLocales: ctx.localizationLocales,
    posterDraft: Boolean(posterDraft),
  })

  for (const endpoint of [
    createMediaUsageEndpoint({ mediaCollectionSlug: slug }),
    videoSourceEndpoint,
    posterEndpoint,
  ]) {
    if (endpoint) ctx.registerEndpoint(scopeEndpointToCollection(slug, endpoint))
  }

  const upload: UploadConfig = mediaUploadConfig(uploadConfig, {
    disableLocalStorage: settings.disableLocalStorage ?? true,
    sharpConfigured,
    cdnBaseUrl,
  })

  const collectionSlugs = [...ctx.configuredMediaSlugs]
  const mediaAfterRead = createSanityMediaAfterReadHook({
    collectionSlug: slug,
    cdnBaseUrl,
    resolvedPreset: populate.preset,
    localPopulate: populate.localPopulate,
    includeImageDetails: populate.includeImageDetails,
    localizedAltGroup,
    useVideoPosterThumbnail: uploadConfig.adminThumbnail == null,
  })

  let hooks = uploadStageHooks(collection.hooks ?? {}, {
    slug,
    mediaAfterRead,
    cdnBaseUrl,
    nativeProcessing: Boolean(ctx.nativeProcessing),
    sharpConfigured,
    serverCrop,
    posterDraft,
    pluginUploadMaxSize,
    collectionUploadMaxSize: settings.uploadMaxSize,
    localizedAltGroup,
  })
  if (ctx.dedupeUploads && ctx.cloudStorageEnabled) hooks = dedupeHooks(hooks, slug)
  const guardReferences =
    settings.preventDeleteWhenReferenced !== undefined
      ? settings.preventDeleteWhenReferenced
      : ctx.preventDeleteWhenReferenced
  if (guardReferences) hooks = referenceGuardHooks(hooks, slug)
  if (ctx.assetCleanupEnabled) {
    hooks = assetCleanupGuardHooks(hooks, {
      slug,
      collectionSlugs,
      projectId: ctx.projectId,
      dataset: ctx.dataset,
    })
  }
  if (fullCloud) {
    const useExternalUpload = Boolean(
      (options.upload?.transport || ctx.nativeProcessing) && ctx.client
    )
    hooks = uploadChainHooks(hooks, {
      cdnBaseUrl,
      posterDraftHook: posterDraft?.finalize,
      externalUploadHook:
        useExternalUpload && ctx.client
          ? createSanityExternalUploadAfterChangeHook({
              assetCleanupEnabled: ctx.assetCleanupEnabled,
              cdnBaseUrl,
              client: ctx.client,
              dataset: options.dataset,
              dedupeUploads: ctx.dedupeUploads,
              folder: settings.folder,
              folders: options.folders,
              maxSizeFor: (mimeType, filename) =>
                resolveUploadMaxSizeBytes(classifyUploadMediaKind(mimeType, filename), maxSizes),
              projectId: options.projectId,
              transport: options.upload?.transport,
              nativeProcessing: Boolean(ctx.nativeProcessing),
            })
          : undefined,
    })
  }
  if (ctx.assetCleanupEnabled && fullCloud) {
    hooks = assetCleanupAfterChangeHooks(hooks, {
      collectionSlugs,
      projectId: ctx.projectId,
      dataset: ctx.dataset,
    })
  }

  return {
    ...collection,
    defaultPopulate: presetUsesDefaultPopulate(populate.preset)
      ? sanityMediaDefaultPopulateSelect()
      : collection.defaultPopulate,
    forceSelect: { ...sanityMediaForceSelect, ...collection.forceSelect },
    admin: mediaAdmin(collection, {
      gallery: collectionAdmin.gallery,
      busyShield: collectionAdmin.uploadBusyShield,
      videoPlayer: collectionAdmin.videoPlayer,
      titleInput,
      usageAccess: ctx.usageAccess,
      projectId: options.projectId,
      mongo: ctx.mongo,
      cdnBaseUrl,
      hasVideoSource: Boolean(videoSourceEndpoint),
      hasPosterDraft: Boolean(posterDraft),
      imageOptimization: ctx.imageOptimization,
      videoOptimization: ctx.videoOptimization,
      nativeProcessing: ctx.nativeProcessing,
      imageMaxOutputBytes,
      videoMaxOutputBytes,
    }),
    fields: appendAfterReadToUrlField(
      fields,
      createSanityMediaUrlFieldAfterReadHook({ cdnBaseUrl })
    ),
    upload,
    hooks,
  }
}
