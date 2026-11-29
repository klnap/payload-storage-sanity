import type { SanityStoragePluginOptions } from '@/core/config'
import { isSanitySyncEnabled } from './isSanitySyncEnabled'
import { validateSanityMediaFolderOption } from './mediaFolders'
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

  assertValidWebhookMaxBodySizeBytes(sync?.webhook?.maxBodySizeBytes)
}
