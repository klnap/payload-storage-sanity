import type { Config } from 'payload'
import type { NativeProcessing } from '@/core/processing/nativeContract'
import type { ProcessingMode } from '@/core/processing/options'
import type { resolveSanitySyncConfig } from '@/payload/sync'
import { hasUpload } from './pluginCollections'

const SHARP_UPLOAD_OPTIONS = ['resizeOptions', 'formatOptions', 'trimOptions', 'constructorOptions']

/** Sharp-only upload options are rejected when the host config has no Sharp. */
export function assertSharpUploadOptions(config: Config, slugs: ReadonlySet<string>): void {
  for (const slug of slugs) {
    const collection = config.collections?.find((entry) => entry.slug === slug)
    const collectionUpload = collection?.upload
    if (!collection || typeof collectionUpload !== 'object' || collectionUpload === null) continue
    const configuredSharpOption = SHARP_UPLOAD_OPTIONS.find(
      (key) => collectionUpload[key as keyof typeof collectionUpload] != null
    )
    if (configuredSharpOption || collectionUpload.withMetadata) {
      throw new Error(
        `payload-storage-sanity: collections.${slug}.upload.${configuredSharpOption ?? 'withMetadata'} requires Payload Sharp processing. Configure sharp in the host Payload config or remove the Sharp-specific upload option.`
      )
    }
  }
}

/** Server image processing replaces Payload image transforms, so both cannot be configured. */
export function assertNativeImageUploadOptions(config: Config, slugs: ReadonlySet<string>): void {
  for (const collection of config.collections ?? []) {
    // `upload: null` is not an upload collection; `assertMediaCollectionsReady` reports it.
    if (
      !slugs.has(collection.slug) ||
      typeof collection.upload !== 'object' ||
      !collection.upload
    ) {
      continue
    }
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

function assertHttpsOrigin(serverURL: string | undefined): void {
  let parsed: URL | undefined
  try {
    parsed = serverURL ? new URL(serverURL) : undefined
  } catch {
    parsed = undefined
  }
  const localHTTP =
    parsed?.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  if (
    !parsed ||
    (parsed.protocol !== 'https:' && !localHTTP) ||
    parsed.pathname !== '/' ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(
      'payload-storage-sanity: `serverURL` must be an HTTPS origin (localhost HTTP is allowed outside production) when `upload.transport` is enabled.'
    )
  }
}

export function assertUploadTransportAllowed(input: {
  enabled: boolean
  cloudStorageEnabled: boolean
  mediaCount: number
  serverURL?: string
}): void {
  if (!input.enabled) return
  if (!input.cloudStorageEnabled) {
    throw new Error('payload-storage-sanity: `upload.transport` requires storage mode "full".')
  }
  if (input.mediaCount === 0) {
    throw new Error(
      'payload-storage-sanity: `upload.transport` requires at least one configured media collection.'
    )
  }
  assertHttpsOrigin(input.serverURL)
}

/** Direct HTTP uploads cannot be serialized with Sanity asset deletion. */
export function assertTransportSyncCompatible(
  enabled: boolean,
  sync: ReturnType<typeof resolveSanitySyncConfig>
): void {
  if (enabled && sync.webhook?.collectionSlug && sync.onDeleted === 'delete') {
    throw new Error(
      'payload-storage-sanity: `sync.onDeleted: "delete"` cannot be combined with `upload.transport`; direct HTTP uploads cannot be serialized with Sanity asset deletion. Use `onDeleted: "mark"` or the internal upload transport.'
    )
  }
}

/** Plugin-owned collection slugs must not collide with a host collection. */
export function assertCollectionSlugFree(config: Config, slug: string, purpose: string): void {
  if (config.collections?.some((collection) => collection.slug === slug)) {
    throw new Error(`payload-storage-sanity: collection slug "${slug}" is reserved for ${purpose}.`)
  }
}

export function assertMediaCollectionsReady(config: Config, slugs: ReadonlySet<string>): void {
  for (const slug of slugs) {
    const collection = config.collections?.find((entry) => entry.slug === slug)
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
}

/**
 * Startup check for server processing. Each engine is checked only when its media type is set to
 * "server": image needs Sharp, video needs FFmpeg and ffprobe, browser needs nothing.
 */
export function nativeVerifier(
  processing: Record<'image' | 'video', ProcessingMode>,
  native: Pick<NativeProcessing, 'image' | 'video'>
) {
  return async () => {
    if (processing.image === 'server') await native.image.verify()
    if (processing.video === 'server') await native.video.verify()
  }
}
