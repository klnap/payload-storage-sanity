import { cloudStoragePlugin } from '@payloadcms/plugin-cloud-storage'
import type { SanityClient } from '@sanity/client'
import type { PluginOptions as CloudStoragePluginOptions } from '@payloadcms/plugin-cloud-storage/types'
import type { Config, Payload, Plugin } from 'payload'
import type { SanityStorageCollectionOptions, SanityStoragePluginOptions } from '@/core/config'
import {
  applyPayloadUploadFileSizeLimit,
  classifyUploadMediaKind,
  computeMaxUploadByteLimit,
  mergeUploadMaxSizeConfig,
  resolveSanityStorageMode,
  resolveUploadMaxSizeBytes,
  validateSanityStoragePluginOptions,
  warnSanityStorageConfig,
} from '@/core/config'
import { resolveAssetOptimization } from '@/core/config/assetOptimization'
import { resolvePreviewSize } from '@/core/config/previewSize'
import { SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import { mergeSanityStorageTranslations } from '@/core/i18n'
import type { NativeProcessing } from '@/core/processing/nativeContract'
import { resolveProcessing } from '@/core/processing/options'
import { applySanityStorageToAssetCollection } from '@/payload/collection'
import { getLocalizationLocales } from '@/payload/fields'
import { applyUploadFieldPreviews } from '@/payload/fields/uploadFieldPreviews'
import {
  installSanityAssetCleanup,
  sanityAssetCleanupCollection,
} from '@/payload/lifecycle/assetCleanup'
import {
  applyMediaRelationshipReferenceHooks,
  applyRichTextReferenceHooks,
} from '@/payload/lifecycle/reference'
import { resolveSanitySyncConfig } from '@/payload/sync'
import {
  SANITY_UPLOAD_SESSION_COLLECTION,
  sanityUploadSessionCollection,
} from '@/payload/upload-transport'
import { resolveSanityUsageAccess } from '@/payload/usage/projectUsageAccess'
import { createSanityClient } from '@/sanity/client'
import type { createNativeProcessingEndpoints } from './endpoints/nativeProcessing'
import {
  collectionSettings,
  collectionsWithStorageAdapters,
  resolveCollections,
} from './pluginCollections'
import {
  assertEndpointRouting,
  createPluginEndpoints,
  type UploadTransportOption,
} from './pluginEndpoints'
import {
  assertCollectionSlugFree,
  assertMediaCollectionsReady,
  nativeVerifier,
  assertNativeImageUploadOptions,
  assertSharpUploadOptions,
  assertTransportSyncCompatible,
  assertUploadTransportAllowed,
} from './pluginValidation'

export type SanityStorageOptions = SanityStoragePluginOptions

export function sanityStorage(options: SanityStorageOptions): Plugin {
  return createSanityStorage(options)
}

export function createSanityStorage(
  options: SanityStorageOptions,
  native?: NativeProcessing & { createEndpoints: typeof createNativeProcessingEndpoints }
): Plugin {
  validateSanityStoragePluginOptions(options)
  const processing = resolveProcessing(options.processing)
  const nativeImage = processing.image === 'server'
  const nativeVideo = processing.video === 'server'
  if ((nativeImage || nativeVideo) && !native) {
    throw new Error(
      'payload-storage-sanity: import sanityStorage from @klnap/payload-storage-sanity/server to use server processing.'
    )
  }
  const previewSize = resolvePreviewSize(options.admin?.previewSize, 'admin.previewSize')

  const {
    projectId,
    dataset,
    token,
    apiVersion,
    resolveFetch,
    cdnBaseUrl,
    mode: modeOption,
    dedupeUploads = false,
    preventDeleteWhenReferenced = true,
    deleteSanityAssets = true,
    sync,
    uploadMaxSize: pluginUploadMaxSize,
    admin: pluginAdmin,
  } = options

  const client = createSanityClient({ projectId, dataset, token, apiVersion, resolveFetch })
  const storageMode = resolveSanityStorageMode({ mode: modeOption })
  const { cloudStorageEnabled, alwaysInsertFields } = storageMode

  const { image: imageOptimization, video: videoOptimization } = resolveAssetOptimization(
    options.optimization,
    cloudStorageEnabled
  )
  if (!cloudStorageEnabled && (imageOptimization || videoOptimization)) {
    const kind = imageOptimization ? 'image' : 'video'
    throw new Error(`payload-storage-sanity: optimization.${kind} requires storage mode "full".`)
  }

  return (incomingConfig: Config): Config => {
    const collections = resolveCollections(options, incomingConfig, cloudStorageEnabled)
    const configuredMediaSlugs = new Set(Object.keys(collections))
    const nativeEnabled = Boolean(
      native && cloudStorageEnabled && configuredMediaSlugs.size && (nativeImage || nativeVideo)
    )
    if (nativeEnabled && !(typeof process !== 'undefined' && process.versions?.node)) {
      throw new Error('payload-storage-sanity: server processing requires the Node.js runtime.')
    }
    const sharpConfigured = typeof incomingConfig.sharp === 'function'
    if (!sharpConfigured) assertSharpUploadOptions(incomingConfig, configuredMediaSlugs)
    if (nativeEnabled && nativeImage) {
      assertNativeImageUploadOptions(incomingConfig, configuredMediaSlugs)
    }
    const uploadTransport = options.upload?.transport
    assertUploadTransportAllowed({
      enabled: Boolean(uploadTransport),
      cloudStorageEnabled,
      mediaCount: configuredMediaSlugs.size,
      serverURL: incomingConfig.serverURL,
    })
    if (uploadTransport || nativeEnabled) {
      assertCollectionSlugFree(incomingConfig, SANITY_UPLOAD_SESSION_COLLECTION, 'upload sessions')
    }
    const resolvedSync = resolveSanitySyncConfig(sync, configuredMediaSlugs.values().next().value)
    const assetCleanupEnabled =
      deleteSanityAssets &&
      cloudStorageEnabled &&
      storageMode.mode === 'full' &&
      configuredMediaSlugs.size > 0
    if (assetCleanupEnabled) {
      assertCollectionSlugFree(
        incomingConfig,
        sanityAssetCleanupCollection.slug,
        'asset cleanup records'
      )
    }
    assertTransportSyncCompatible(Boolean(uploadTransport), resolvedSync)

    if (configuredMediaSlugs.size === 0 && !resolvedSync.enabled) {
      return incomingConfig
    }

    // Type generation only needs the schema; uploads cannot run in that process.
    if (cloudStorageEnabled && process.env.PAYLOAD_GENERATING_TYPES !== 'true') {
      warnSanityStorageConfig({ projectId, dataset, token })
    }

    const collectionsWithAdapter = collectionsWithStorageAdapters(collections, {
      enabled: cloudStorageEnabled,
      adapter: {
        client,
        cdnBaseUrl,
        folders: options.folders,
        projectId,
        dataset,
        token,
        dedupeUploads,
        serializeAssetDeletion:
          assetCleanupEnabled ||
          (resolvedSync.webhook?.collectionSlug != null && resolvedSync.onDeleted === 'delete'),
        transport: uploadTransport,
        nativeProcessing: nativeEnabled,
      },
    })
    const storagePlugin = cloudStoragePlugin({
      enabled: cloudStorageEnabled,
      alwaysInsertFields,
      collections: collectionsWithAdapter as CloudStoragePluginOptions['collections'],
    })
    const guardedMediaSlugs = Object.keys(collections).filter((slug) => {
      const collectionOptions = collections[slug]
      return typeof collectionOptions === 'object' &&
        collectionOptions.preventDeleteWhenReferenced !== undefined
        ? collectionOptions.preventDeleteWhenReferenced
        : preventDeleteWhenReferenced
    })

    // Upload limits are resolved per collection; a collection outside the selection has none.
    const uploadLimitFor = (
      selected: true | SanityStorageCollectionOptions,
      mimeType: string,
      filename: string
    ) =>
      resolveUploadMaxSizeBytes(
        classifyUploadMediaKind(mimeType, filename),
        mergeUploadMaxSizeConfig(pluginUploadMaxSize, collectionSettings(selected).uploadMaxSize)
      )

    const usageAccess = resolveSanityUsageAccess(pluginAdmin?.usage, configuredMediaSlugs)
    const endpoints = createPluginEndpoints({
      client,
      projectId,
      dataset,
      usage: usageAccess ? { access: usageAccess, options: pluginAdmin?.usage } : undefined,
      uploadTransport,
      maxSizeFor: (collection, mimeType, filename) => {
        const selected = collections[collection]
        return selected ? uploadLimitFor(selected, mimeType, filename) : undefined
      },
      sync: resolvedSync,
      assetCleanup:
        assetCleanupEnabled && client ? { collectionSlugs: [...configuredMediaSlugs] } : undefined,
    })

    assertMediaCollectionsReady(incomingConfig, configuredMediaSlugs)
    const configForStorage =
      uploadTransport || assetCleanupEnabled || nativeEnabled
        ? {
            ...incomingConfig,
            collections: [
              ...(incomingConfig.collections ?? []),
              ...(assetCleanupEnabled ? [sanityAssetCleanupCollection] : []),
              ...(uploadTransport || nativeEnabled ? [sanityUploadSessionCollection] : []),
            ],
          }
        : incomingConfig
    const storageConfig = storagePlugin(configForStorage)
    const maxUploadBytes = computeMaxUploadByteLimit(pluginUploadMaxSize, collections)
    const config =
      maxUploadBytes == null
        ? storageConfig
        : applyPayloadUploadFileSizeLimit(storageConfig, maxUploadBytes)
    const localizationLocales = getLocalizationLocales(config)
    const requestSizeLimit = config.upload?.requestSizeLimit
    const internalUploadMaxBytes = uploadTransport
      ? undefined
      : Math.min(
          config.upload?.limits?.fileSize ?? config.bodyParser?.limits?.fileSize ?? Infinity,
          typeof requestSizeLimit === 'number' && requestSizeLimit > 0 ? requestSizeLimit : Infinity
        )
    if (nativeEnabled && native) {
      endpoints.push(
        ...native.createEndpoints({
          client,
          cleanupEnabled: assetCleanupEnabled,
          projectId,
          dataset,
          native: {
            ...(nativeImage && { image: native.image }),
            ...(nativeVideo && { video: native.video }),
          },
          imageOptimization,
          videoOptimization,
          transport: uploadTransport,
          limit(collection, mime, filename) {
            const selected = collections[collection]
            if (!selected) return 0
            const limit = uploadLimitFor(selected, mime, filename)
            return Math.min(
              limit ?? Infinity,
              uploadTransport?.maxSizeBytes ?? internalUploadMaxBytes ?? Infinity
            )
          },
        })
      )
    }
    const resolvedOptions: SanityStoragePluginOptions = { ...options, collections }
    const mediaConfiguredCollections = (config.collections ?? []).map((collection) =>
      applySanityStorageToAssetCollection(collection, {
        client,
        options: resolvedOptions,
        collections,
        configuredMediaSlugs,
        usageAccess,
        registerEndpoint: (endpoint) => endpoints.push(endpoint),
        localizationLocales,
        pluginAdmin,
        imageOptimization,
        videoOptimization,
        internalUploadMaxBytes: Number.isFinite(internalUploadMaxBytes)
          ? internalUploadMaxBytes
          : undefined,
        pluginUploadMaxSize,
        dedupeUploads,
        preventDeleteWhenReferenced,
        cloudStorageEnabled,
        storageMode,
        cdnBaseUrl,
        sharpConfigured,
        assetCleanupEnabled,
        nativeProcessing: nativeEnabled ? processing : undefined,
        projectId,
        dataset,
        mongo: config.db?.name === 'mongoose',
      })
    )
    assertEndpointRouting(config, endpoints)

    let nextConfig: Config = {
      ...config,
      onInit: createOnInit({
        requiresTransactions: Boolean(uploadTransport || nativeEnabled),
        adapterSlugs: cloudStorageEnabled ? [...configuredMediaSlugs] : undefined,
        assetCleanup:
          assetCleanupEnabled && client
            ? { client, collectionSlugs: [...configuredMediaSlugs] }
            : undefined,
        verifyNative: nativeEnabled && native ? nativeVerifier(processing, native) : undefined,
        prior: config.onInit,
      }),
      admin: withSanityAdmin(config.admin, uploadTransport),
      i18n: mergeSanityStorageTranslations(config.i18n),
      endpoints: [...(config.endpoints ?? []), ...endpoints],
      collections: mediaConfiguredCollections,
    }

    // Rich text can embed media, so writes to rich-text hosts take the same lock as the media delete guard.
    nextConfig = applyRichTextReferenceHooks(nextConfig, [...configuredMediaSlugs])
    if (guardedMediaSlugs.length > 0) {
      nextConfig = applyMediaRelationshipReferenceHooks(
        nextConfig,
        guardedMediaSlugs,
        localizationLocales.map(({ code }) => code)
      )
    }

    return applyUploadFieldPreviews(nextConfig, configuredMediaSlugs, previewSize, cdnBaseUrl)
  }
}

function withSanityAdmin(
  admin: Config['admin'],
  uploadTransport: UploadTransportOption | undefined
): NonNullable<Config['admin']> {
  return {
    ...admin,
    ...(uploadTransport
      ? {
          custom: {
            ...admin?.custom,
            sanityStorageUpload: {
              endpoint: uploadTransport.endpoint,
              maxSizeBytes: uploadTransport.maxSizeBytes,
              protocolVersion: uploadTransport.protocolVersion,
              ticketPath: SANITY_STORAGE_PATHS.uploadTickets,
            },
          },
        }
      : undefined),
    components: {
      ...admin?.components,
      providers: [
        ...(admin?.components?.providers ?? []),
        {
          path: '@klnap/payload-storage-sanity/admin#SanityStorageStyles',
        },
      ],
    },
  }
}

/**
 * Runs before the host's own onInit. Transactional features need the verified PostgreSQL adapter,
 * and each media collection must still use the Sanity adapter (another plugin may replace it).
 */
function createOnInit(input: {
  requiresTransactions: boolean
  adapterSlugs?: string[]
  assetCleanup?: { client: SanityClient; collectionSlugs: string[] }
  verifyNative?: () => Promise<void>
  prior?: Config['onInit']
}): NonNullable<Config['onInit']> {
  return async (payload) => {
    if (input.requiresTransactions) assertTransactionAdapter(payload)
    if (input.adapterSlugs) assertSanityAdapters(payload, input.adapterSlugs)
    if (input.assetCleanup) {
      const installed = installSanityAssetCleanup({
        payload,
        client: input.assetCleanup.client,
        collectionSlugs: input.assetCleanup.collectionSlugs,
      })
      if (!installed && !/postgres/.test(payload.db.packageName ?? '')) {
        payload.logger.warn(
          '[@klnap/payload-storage-sanity] Automatic Sanity asset cleanup is disabled for this database adapter; use PostgreSQL or set deleteSanityAssets: false.'
        )
      }
    }
    await input.verifyNative?.()
    await input.prior?.(payload)
  }
}

function assertTransactionAdapter(payload: Payload): void {
  const db = payload.db as typeof payload.db & { name?: string }
  if (
    db.name !== 'postgres' ||
    typeof db.beginTransaction !== 'function' ||
    typeof db.commitTransaction !== 'function' ||
    typeof db.rollbackTransaction !== 'function'
  ) {
    throw new Error(
      'payload-storage-sanity: external uploads and server processing require the verified PostgreSQL transaction adapter.'
    )
  }
}

function assertSanityAdapters(payload: Payload, slugs: string[]): void {
  for (const slug of slugs) {
    const collection = payload.config.collections.find((entry) => entry.slug === slug)
    if (
      !collection ||
      typeof collection.upload !== 'object' ||
      collection.upload === null ||
      collection.upload.adapter !== 'sanity'
    ) {
      throw new Error(
        `payload-storage-sanity: another storage plugin replaced the adapter for collection "${slug}"; check plugin order`
      )
    }
  }
}
