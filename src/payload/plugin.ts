import { cloudStoragePlugin } from '@payloadcms/plugin-cloud-storage'
import type { PluginOptions as CloudStoragePluginOptions } from '@payloadcms/plugin-cloud-storage/types'
import type { Config, Endpoint, Plugin } from 'payload'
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
import { SANITY_STORAGE_NAMESPACE, SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import { mergeSanityStorageTranslations } from '@/core/i18n'
import type { NativeProcessing } from '@/core/processing/nativeContract'
import { resolveProcessing } from '@/core/processing/options'
import { applySanityStorageToAssetCollection } from '@/payload/collection'
import { getLocalizationLocales } from '@/payload/fields'
import { applyUploadFieldPreviews } from '@/payload/fields/uploadFieldPreviews'
import {
  createSanityAssetCleanupEndpoint,
  installSanityAssetCleanup,
  sanityAssetCleanupCollection,
} from '@/payload/lifecycle/assetCleanup'
import {
  applyMediaRelationshipReferenceHooks,
  applyRichTextReferenceHooks,
} from '@/payload/lifecycle/reference'
import { createSanityAdapter } from '@/payload/storage'
import {
  createSanityReconcileEndpoint,
  createSanityWebhookEndpoint,
  resolveSanitySyncConfig,
} from '@/payload/sync'
import {
  createSanityUploadTransportEndpoints,
  SANITY_UPLOAD_SESSION_COLLECTION,
  sanityUploadSessionCollection,
} from '@/payload/upload-transport'
import { resolveSanityUsageAccess } from '@/payload/usage/projectUsageAccess'
import { createSanityClient } from '@/sanity/client'
import { createSanityUsageReader } from '@/sanity/usage/read'
import type { createNativeProcessingEndpoints } from './endpoints/nativeProcessing'
import { createSanityUsageEndpoint } from './endpoints/sanityUsageEndpoint'

export type SanityStorageOptions = SanityStoragePluginOptions

type SelectedCollections = Record<string, true | SanityStorageCollectionOptions>

function hasUpload(collection: NonNullable<Config['collections']>[number]): boolean {
  return collection.upload === true || (collection.upload != null && collection.upload !== false)
}

function hasStorageAdapter(collection: NonNullable<Config['collections']>[number]): boolean {
  return (
    typeof collection.upload === 'object' &&
    collection.upload !== null &&
    collection.upload.adapter != null
  )
}

/** `true`, `{}` and objects without `enabled: false` are enabled; `false` excludes. */
function isCollectionEnabled(value: boolean | SanityStorageCollectionOptions | undefined): boolean {
  if (typeof value === 'boolean') return value
  return value?.enabled !== false
}

function resolveCollections(
  options: SanityStoragePluginOptions,
  config: Config,
  cloudStorageEnabled: boolean
): SelectedCollections {
  const configured = options.collections
  const payloadCollections = config.collections ?? []

  if (configured === undefined) {
    return Object.fromEntries(
      payloadCollections
        .filter((collection) => hasUpload(collection))
        // Collections with their own adapter are never rewritten by discovery, in any mode.
        .filter((collection) => !hasStorageAdapter(collection))
        .map(({ slug }) => [slug, true])
    )
  }

  const enabled: SelectedCollections = {}

  for (const [slug, value] of Object.entries(configured)) {
    // Every key must name a real collection, so typos fail even for excluded entries.
    const collection = payloadCollections.find((entry) => entry.slug === slug)
    if (!collection) {
      throw new Error(
        `payload-storage-sanity: configured collection "${slug}" does not exist in Payload config`
      )
    }
    if (!isCollectionEnabled(value)) continue

    if (!hasUpload(collection)) {
      throw new Error(
        `payload-storage-sanity: configured collection "${slug}" must have upload enabled`
      )
    }
    if (cloudStorageEnabled && hasStorageAdapter(collection)) {
      throw new Error(
        `payload-storage-sanity: collection "${slug}" already has a storage adapter; refusing to replace it`
      )
    }
    enabled[slug] = typeof value === 'object' ? value : true
  }

  return enabled
}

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
    if (!sharpConfigured) {
      for (const slug of configuredMediaSlugs) {
        const collection = incomingConfig.collections?.find((entry) => entry.slug === slug)
        const collectionUpload = collection?.upload
        if (!collection || typeof collectionUpload !== 'object' || collectionUpload === null)
          continue
        const sharpOptions = ['resizeOptions', 'formatOptions', 'trimOptions', 'constructorOptions']
        const configuredSharpOption = sharpOptions.find(
          (key) => collectionUpload[key as keyof typeof collectionUpload] != null
        )
        if (configuredSharpOption || collectionUpload.withMetadata) {
          throw new Error(
            `payload-storage-sanity: collections.${slug}.upload.${configuredSharpOption ?? 'withMetadata'} requires Payload Sharp processing. Configure sharp in the host Payload config or remove the Sharp-specific upload option.`
          )
        }
      }
    }
    if (nativeEnabled && nativeImage) {
      for (const collection of incomingConfig.collections ?? []) {
        if (!configuredMediaSlugs.has(collection.slug) || typeof collection.upload !== 'object')
          continue
        const upload = collection.upload
        if (
          upload.imageSizes?.length ||
          upload.resizeOptions ||
          upload.formatOptions ||
          upload.trimOptions ||
          upload.constructorOptions ||
          upload.withMetadata
        ) {
          throw new Error(
            `payload-storage-sanity: remove Payload image transformation options from "${collection.slug}" when using server image processing.`
          )
        }
      }
    }
    const uploadTransport = options.upload?.transport
    if (uploadTransport && !cloudStorageEnabled) {
      throw new Error('payload-storage-sanity: `upload.transport` requires storage mode "full".')
    }
    if (uploadTransport && configuredMediaSlugs.size === 0) {
      throw new Error(
        'payload-storage-sanity: `upload.transport` requires at least one configured media collection.'
      )
    }
    if (uploadTransport) {
      let serverURL: URL | undefined
      try {
        serverURL = incomingConfig.serverURL ? new URL(incomingConfig.serverURL) : undefined
      } catch {
        serverURL = undefined
      }
      const localHTTP =
        serverURL?.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(serverURL.hostname)
      if (
        !serverURL ||
        (serverURL.protocol !== 'https:' && !localHTTP) ||
        serverURL.pathname !== '/' ||
        serverURL.username ||
        serverURL.password ||
        serverURL.search ||
        serverURL.hash
      ) {
        throw new Error(
          'payload-storage-sanity: `serverURL` must be an HTTPS origin (localhost HTTP is allowed outside production) when `upload.transport` is enabled.'
        )
      }
    }
    if (
      (uploadTransport || nativeEnabled) &&
      incomingConfig.collections?.some(
        (collection) => collection.slug === SANITY_UPLOAD_SESSION_COLLECTION
      )
    ) {
      throw new Error(
        `payload-storage-sanity: collection slug "${SANITY_UPLOAD_SESSION_COLLECTION}" is reserved for upload sessions.`
      )
    }
    const firstCollectionSlug = configuredMediaSlugs.values().next().value
    const resolvedSync = resolveSanitySyncConfig(sync, firstCollectionSlug)
    const assetCleanupEnabled =
      deleteSanityAssets &&
      cloudStorageEnabled &&
      storageMode.mode === 'full' &&
      configuredMediaSlugs.size > 0

    if (
      assetCleanupEnabled &&
      incomingConfig.collections?.some(
        (collection) => collection.slug === sanityAssetCleanupCollection.slug
      )
    ) {
      throw new Error(
        `payload-storage-sanity: collection slug "${sanityAssetCleanupCollection.slug}" is reserved for asset cleanup records.`
      )
    }

    if (
      uploadTransport &&
      resolvedSync.webhook?.collectionSlug &&
      resolvedSync.onDeleted === 'delete'
    ) {
      throw new Error(
        'payload-storage-sanity: `sync.onDeleted: "delete"` cannot be combined with `upload.transport`; direct HTTP uploads cannot be serialized with Sanity asset deletion. Use `onDeleted: "mark"` or the internal upload transport.'
      )
    }

    if (configuredMediaSlugs.size === 0 && !resolvedSync.enabled) {
      return incomingConfig
    }

    // Type generation only needs the schema; uploads cannot run in that process.
    if (cloudStorageEnabled && process.env.PAYLOAD_GENERATING_TYPES !== 'true') {
      warnSanityStorageConfig({ projectId, dataset, token })
    }

    const collectionsWithAdapter = Object.fromEntries(
      Object.entries(collections).map(([slug, collOptions]) => {
        const base =
          collOptions === true
            ? {
                disablePayloadAccessControl: true,
              }
            : {
                prefix: collOptions.prefix,
                disableLocalStorage: collOptions.disableLocalStorage,
                disablePayloadAccessControl: collOptions.disablePayloadAccessControl ?? true,
              }

        return [
          slug,
          {
            ...base,
            adapter: cloudStorageEnabled
              ? createSanityAdapter({
                  client,
                  cdnBaseUrl,
                  folder: collOptions === true ? undefined : collOptions.folder,
                  folders: options.folders,
                  projectId,
                  dataset,
                  token,
                  dedupeUploads,
                  serializeAssetDeletion:
                    assetCleanupEnabled ||
                    (resolvedSync.webhook?.collectionSlug != null &&
                      resolvedSync.onDeleted === 'delete'),
                  transport: uploadTransport,
                  nativeProcessing: nativeEnabled,
                })
              : null,
          },
        ]
      })
    )
    const cloudCollections = collectionsWithAdapter as CloudStoragePluginOptions['collections']
    const storagePlugin = cloudStoragePlugin({
      enabled: cloudStorageEnabled,
      alwaysInsertFields,
      collections: cloudCollections,
    })
    const guardedMediaSlugs = Object.keys(collections).filter((slug) => {
      const collectionOptions = collections[slug]
      return typeof collectionOptions === 'object' &&
        collectionOptions.preventDeleteWhenReferenced !== undefined
        ? collectionOptions.preventDeleteWhenReferenced
        : preventDeleteWhenReferenced
    })
    const endpoints: Endpoint[] = []
    const usageAccess = resolveSanityUsageAccess(pluginAdmin?.usage, configuredMediaSlugs)
    if (usageAccess) {
      endpoints.push(
        createSanityUsageEndpoint(
          usageAccess,
          createSanityUsageReader(client, projectId, pluginAdmin?.usage)
        )
      )
    }

    if (uploadTransport) {
      endpoints.push(
        ...createSanityUploadTransportEndpoints({
          dataset,
          projectId,
          transport: uploadTransport,
          maxSizeFor: (collection, mimeType, filename) => {
            const collectionOptions = collections[collection]
            if (!collectionOptions) return undefined
            return resolveUploadMaxSizeBytes(
              classifyUploadMediaKind(mimeType, filename),
              mergeUploadMaxSizeConfig(
                pluginUploadMaxSize,
                collectionOptions === true ? undefined : collectionOptions.uploadMaxSize
              )
            )
          },
        })
      )
    }

    if (resolvedSync.webhook?.collectionSlug) {
      endpoints.push(
        createSanityWebhookEndpoint({
          client,
          collectionSlug: resolvedSync.webhook.collectionSlug,
          webhookSecret: resolvedSync.webhook.secret,
          projectId,
          dataset,
          onDeleted: resolvedSync.onDeleted,
        })
      )
    }

    if (resolvedSync.reconcile?.collectionSlug) {
      endpoints.push(
        createSanityReconcileEndpoint({
          client,
          collectionSlug: resolvedSync.reconcile.collectionSlug,
          access: resolvedSync.access,
        })
      )
    }

    if (assetCleanupEnabled && client) {
      endpoints.push(
        createSanityAssetCleanupEndpoint({
          access: resolvedSync.access,
          client,
          collectionSlugs: [...configuredMediaSlugs],
        })
      )
    }

    for (const slug of configuredMediaSlugs) {
      const collection = incomingConfig.collections?.find((entry) => entry.slug === slug)
      if (!collection || !hasUpload(collection)) {
        throw new Error(
          `payload-storage-sanity: configured collection "${slug}" must exist and have upload enabled`
        )
      }
      if (collection.endpoints === false) {
        throw new Error(
          `payload-storage-sanity: collection "${slug}" disables endpoints required for the media API`
        )
      }
    }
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
            const limit = resolveUploadMaxSizeBytes(
              classifyUploadMediaKind(mime, filename),
              mergeUploadMaxSizeConfig(
                pluginUploadMaxSize,
                selected === true ? undefined : selected.uploadMaxSize
              )
            )
            return Math.min(
              limit ?? Infinity,
              uploadTransport?.maxSizeBytes ?? internalUploadMaxBytes ?? Infinity
            )
          },
        })
      )
    }
    const resolvedOptions: SanityStoragePluginOptions = { ...options, collections }
    const priorOnInit = config.onInit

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

    // Payload dispatches a first segment matching a collection slug to collection routes.
    if (
      endpoints.length &&
      config.collections?.some(({ slug }) => slug === SANITY_STORAGE_NAMESPACE)
    ) {
      throw new Error(
        `payload-storage-sanity: collection slug "${SANITY_STORAGE_NAMESPACE}" is reserved for plugin endpoints`
      )
    }
    for (const endpoint of config.endpoints ?? []) {
      if (
        endpoints.some(
          (sanityEndpoint) =>
            endpoint.method.toLowerCase() === sanityEndpoint.method.toLowerCase() &&
            endpoint.path === sanityEndpoint.path
        )
      ) {
        throw new Error(
          `payload-storage-sanity: endpoint ${endpoint.method.toUpperCase()} ${endpoint.path} conflicts with a host endpoint`
        )
      }
    }

    let nextConfig: Config = {
      ...config,
      onInit: async (payload) => {
        if (uploadTransport || nativeEnabled) {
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
        if (cloudStorageEnabled) {
          for (const slug of configuredMediaSlugs) {
            const collection = payload.config.collections.find((entry) => entry.slug === slug)
            if (
              !collection ||
              typeof collection.upload !== 'object' ||
              collection.upload.adapter !== 'sanity'
            ) {
              throw new Error(
                `payload-storage-sanity: another storage plugin replaced the adapter for collection "${slug}"; check plugin order`
              )
            }
          }
        }
        if (assetCleanupEnabled && client) {
          const installed = installSanityAssetCleanup({
            payload,
            client,
            collectionSlugs: [...configuredMediaSlugs],
          })
          if (!installed && !/postgres/.test(payload.db.packageName ?? '')) {
            payload.logger.warn(
              '[@klnap/payload-storage-sanity] Automatic Sanity asset cleanup is disabled for this database adapter; use PostgreSQL or set deleteSanityAssets: false.'
            )
          }
        }
        if (nativeEnabled && native) {
          if (nativeImage) await native.image.verify()
          if (nativeVideo) await native.video.verify()
        }
        await priorOnInit?.(payload)
      },
      admin: {
        ...config.admin,
        ...(uploadTransport
          ? {
              custom: {
                ...config.admin?.custom,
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
          ...config.admin?.components,
          providers: [
            ...(config.admin?.components?.providers ?? []),
            {
              path: '@klnap/payload-storage-sanity/admin#SanityStorageStyles',
            },
          ],
        },
      },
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
