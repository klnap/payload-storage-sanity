import type { Config } from 'payload'
import type { SanityStorageCollectionOptions, SanityStoragePluginOptions } from '@/core/config'
import { createSanityAdapter } from '@/payload/storage'

export type SelectedCollections = Record<string, true | SanityStorageCollectionOptions>

export function hasUpload(collection: NonNullable<Config['collections']>[number]): boolean {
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

/** Per-collection options with the `true` shorthand read as an empty object. */
export function collectionSettings(
  value: true | SanityStorageCollectionOptions
): SanityStorageCollectionOptions {
  return value === true ? {} : value
}

export function resolveCollections(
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

type SanityAdapterOptions = Omit<Parameters<typeof createSanityAdapter>[0], 'folder'>

/** Gives each selected collection its Sanity storage adapter and the Payload options that go with it. */
export function collectionsWithStorageAdapters(
  collections: SelectedCollections,
  input: { enabled: boolean; adapter: SanityAdapterOptions }
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(collections).map(([slug, selected]) => {
      const base =
        selected === true
          ? { disablePayloadAccessControl: true }
          : {
              prefix: selected.prefix,
              disableLocalStorage: selected.disableLocalStorage,
              disablePayloadAccessControl: selected.disablePayloadAccessControl ?? true,
            }

      return [
        slug,
        {
          ...base,
          adapter: input.enabled
            ? createSanityAdapter({
                ...input.adapter,
                folder: collectionSettings(selected).folder,
              })
            : null,
        },
      ]
    })
  )
}
