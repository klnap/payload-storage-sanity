import { validateSanityMediaFolderOption } from './assetFolders'
import { isSanitySyncEnabled } from './isSanitySyncEnabled'
import type { SanityStoragePluginOptions } from './pluginOptions'
import { resolveSanityStorageMode } from './resolveSanityStorageMode'

function assertValidWebhookMaxBodySizeBytes(value: unknown): void {
  if (value === undefined) return
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value <= 0
  ) {
    throw new Error(
      '[@klnap/payload-storage-sanity] `sync.webhook.maxBodySizeBytes` must be a positive finite integer (bytes).'
    )
  }
}

export function validateSanityStoragePluginOptions(options: SanityStoragePluginOptions): void {
  const { projectId, dataset, token, mode: modeOption, sync } = options

  if (!projectId?.trim()) {
    throw new Error('[@klnap/payload-storage-sanity] `projectId` is required on sanityStorage().')
  }

  if (!dataset?.trim()) {
    throw new Error('[@klnap/payload-storage-sanity] `dataset` is required on sanityStorage().')
  }

  if (options.deleteSanityAssets !== undefined && typeof options.deleteSanityAssets !== 'boolean') {
    throw new Error(
      '[@klnap/payload-storage-sanity] `deleteSanityAssets` must be a boolean when provided.'
    )
  }

  const validateAdmin = (
    admin: { videoPlayer?: string; titleInput?: boolean } | undefined,
    path: string
  ) => {
    if (admin && Object.hasOwn(admin, 'videoOptimization')) {
      throw new Error(
        `[@klnap/payload-storage-sanity] \`${path}.videoOptimization\` was replaced by the plugin option \`optimization.video\`.`
      )
    }
    if (admin?.titleInput !== undefined && typeof admin.titleInput !== 'boolean') {
      throw new Error(`[@klnap/payload-storage-sanity] \`${path}.titleInput\` must be a boolean.`)
    }
    if (
      admin?.videoPlayer !== undefined &&
      admin.videoPlayer !== 'native' &&
      admin.videoPlayer !== 'next-video'
    ) {
      throw new Error(
        `[@klnap/payload-storage-sanity] \`${path}.videoPlayer\` must be "native" or "next-video".`
      )
    }
  }

  validateAdmin(options.admin, 'admin')

  if (options.collections !== undefined) {
    if (
      options.collections == null ||
      typeof options.collections !== 'object' ||
      Array.isArray(options.collections)
    ) {
      throw new Error(
        '[@klnap/payload-storage-sanity] `collections` must be an object keyed by Payload upload collection slug.'
      )
    }

    for (const [slug, collectionOptions] of Object.entries(options.collections)) {
      if (!slug.trim()) {
        throw new Error(
          '[@klnap/payload-storage-sanity] `collections` keys must be non-empty Payload collection slugs.'
        )
      }
      if (typeof collectionOptions === 'boolean') continue
      if (
        collectionOptions == null ||
        typeof collectionOptions !== 'object' ||
        Array.isArray(collectionOptions)
      ) {
        throw new Error(
          `[@klnap/payload-storage-sanity] \`collections.${slug}\` must be a boolean or a collection options object.`
        )
      }
      validateAdmin(collectionOptions.admin, `collections.${slug}.admin`)
      if (
        collectionOptions.enabled !== undefined &&
        typeof collectionOptions.enabled !== 'boolean'
      ) {
        throw new Error(
          `[@klnap/payload-storage-sanity] \`collections.${slug}.enabled\` must be a boolean.`
        )
      }
      if (collectionOptions.localizedFields !== undefined) {
        if (!Array.isArray(collectionOptions.localizedFields)) {
          throw new Error(
            `[@klnap/payload-storage-sanity] \`collections.${slug}.localizedFields\` must be an array.`
          )
        }
        const fieldNames = new Set<string>()
        for (const [index, field] of collectionOptions.localizedFields.entries()) {
          if (
            field == null ||
            typeof field !== 'object' ||
            typeof field.name !== 'string' ||
            !field.name.trim() ||
            typeof field.label !== 'string' ||
            !field.label.trim() ||
            (field.required !== undefined && typeof field.required !== 'boolean')
          ) {
            throw new Error(
              `[@klnap/payload-storage-sanity] \`collections.${slug}.localizedFields[${index}]\` must have a non-empty name and label, and an optional boolean required value.`
            )
          }
          if (fieldNames.has(field.name)) {
            throw new Error(
              `[@klnap/payload-storage-sanity] \`collections.${slug}.localizedFields\` contains duplicate field name "${field.name}".`
            )
          }
          fieldNames.add(field.name)
        }
      }
      if (collectionOptions.folder !== undefined) {
        try {
          validateSanityMediaFolderOption(collectionOptions.folder)
        } catch (error) {
          throw new Error(
            `[@klnap/payload-storage-sanity] \`collections.${slug}.folder\` is invalid: ${
              error instanceof Error ? error.message : String(error)
            }`
          )
        }
      }
    }
  }

  if (options.folders !== undefined) {
    try {
      validateSanityMediaFolderOption(options.folders)
    } catch (error) {
      throw new Error(
        `[@klnap/payload-storage-sanity] \`folders\` is invalid: ${
          error instanceof Error ? error.message : String(error)
        }`
      )
    }
  }

  const storageMode = resolveSanityStorageMode({ mode: modeOption })
  if (storageMode.cloudStorageEnabled && !token?.trim()) {
    throw new Error(
      '[@klnap/payload-storage-sanity] `token` is required when mode is "full" (Sanity uploads).'
    )
  }

  if (
    sync &&
    ('basePath' in sync ||
      (sync.webhook && 'path' in sync.webhook) ||
      (sync.reconcile && 'path' in sync.reconcile))
  ) {
    throw new Error(
      '[@klnap/payload-storage-sanity] Remove sync.basePath, sync.webhook.path, and sync.reconcile.path. Sync endpoints use the fixed /sanity-storage/sync namespace under Payload routes.api.'
    )
  }

  if (isSanitySyncEnabled(sync) && !token?.trim()) {
    throw new Error(
      '[@klnap/payload-storage-sanity] `token` is required when sync.enabled is true (webhook + reconcile fetch Sanity).'
    )
  }

  if (isSanitySyncEnabled(sync) && !sync?.webhook?.secret?.trim()) {
    throw new Error(
      '[@klnap/payload-storage-sanity] `sync.webhook.secret` is required when sync.enabled is true.'
    )
  }

  const upload = options.upload
  if (
    upload !== undefined &&
    (upload == null || typeof upload !== 'object' || Array.isArray(upload))
  ) {
    throw new Error('[@klnap/payload-storage-sanity] `upload` must be an object.')
  }
  const transport = upload?.transport
  if (transport !== undefined) {
    if (transport == null || typeof transport !== 'object' || Array.isArray(transport)) {
      throw new Error(
        '[@klnap/payload-storage-sanity] `upload.transport` must be an HTTP transport configuration.'
      )
    }
    if (transport.protocolVersion !== 1 && transport.protocolVersion !== 2) {
      throw new Error(
        '[@klnap/payload-storage-sanity] `upload.transport.protocolVersion` must be 1 or 2.'
      )
    }
    if (!Number.isSafeInteger(transport.maxSizeBytes) || transport.maxSizeBytes <= 0) {
      throw new Error(
        '[@klnap/payload-storage-sanity] `upload.transport.maxSizeBytes` must be a positive safe integer.'
      )
    }
    let endpoint: URL
    try {
      endpoint = new URL(transport.endpoint)
    } catch {
      throw new Error(
        '[@klnap/payload-storage-sanity] `upload.transport.endpoint` must be an absolute HTTPS URL.'
      )
    }
    const allowLocalHTTP =
      process.env.NODE_ENV !== 'production' &&
      endpoint.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
    if (
      (endpoint.protocol !== 'https:' && !allowLocalHTTP) ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash
    ) {
      throw new Error(
        '[@klnap/payload-storage-sanity] `upload.transport.endpoint` must use HTTPS without credentials, query parameters, or a fragment.'
      )
    }
    if (
      typeof transport.secret !== 'string' ||
      new TextEncoder().encode(transport.secret).length < 32
    ) {
      throw new Error(
        '[@klnap/payload-storage-sanity] `upload.transport.secret` must be at least 32 UTF-8 bytes.'
      )
    }
  }

  assertValidWebhookMaxBodySizeBytes(sync?.webhook?.maxBodySizeBytes)
}
