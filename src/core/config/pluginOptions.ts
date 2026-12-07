import type { ClientConfig } from '@sanity/client'
import type { UploadCollectionSlug } from 'payload'
import type { ProcessingOptions } from '@/core/processing/options'
import type { SanityUsageQuotas } from '../sanityUsage'
import type { SanityMediaFolderOption, SanityMediaFolders } from './assetFolders'
import type { AssetOptimizationOptions } from './assetOptimization'
import type { SanityStorageMode } from './storageMode'
import type { SanitySyncAccessFn } from './syncAccess'
import type { SanityStorageUploadMaxSizeInput } from './uploadMaxSizeTypes'
import type { SanityUsageAccess } from './usageAccess'

export type SanityStorageSyncWebhookConfig = {
  secret: string
  collection?: string
  /**
   * Maximum raw webhook request body size in **bytes** (UTF-8 JSON).
   * Enforced in the webhook handler (Content-Length early reject + bounded read).
   * @default 262144 (256 KiB)
   *
   * Hosts / reverse proxies may impose a lower limit independently; raise those
   * separately when increasing this value. Does not change multipart upload limits.
   */
  maxBodySizeBytes?: number
}

export type SanityStorageSyncReconcileConfig = {
  collection?: string
}

export type SanityStorageSyncConfig = {
  enabled?: boolean
  webhook?: SanityStorageSyncWebhookConfig
  reconcile?: SanityStorageSyncReconcileConfig | false
  onDeleted?: 'mark' | 'delete'
  /**
   * Who may call batch reconcile (`POST /api/sanity-storage/sync/reconcile` by default).
   * @default admin auth collection only (`req.user.collection === config.admin.user`)
   */
  access?: SanitySyncAccessFn
}

export type SanityStorageAdminOptions = {
  /** Show the plugin-managed asset title field when the collection has no title field. @default true */
  titleInput?: boolean
  /** Prevent interaction while a media upload is being saved. @default true */
  uploadBusyShield?: boolean
  /**
   * Replaces the list view with a justified/grid media gallery. Skipped when the collection
   * already has its own list view component.
   * @default true
   */
  gallery?: boolean
  /** Use next-video with the YouTube player.style theme in the media detail preview. Requires optional `next-video` and `player.style` peers. @default 'native' */
  videoPlayer?: 'native' | 'next-video'
}

export type SanityStorageAltOptions = {
  /**
   * Inject localized `alt` group on configured upload collections.
   * @default true
   */
  enabled?: boolean
  /**
   * Require every locale subfield in the injected alt group (or the plain `alt` field
   * when Payload has no localization). Empty values fail validation.
   * @default false
   */
  required?: boolean
}

/** A Payload-owned text field with one subfield per configured content locale. */
export type SanityStorageLocalizedField = {
  /** Top-level field name. Values are stored as `{ [localeCode]: string }`. */
  name: string
  /** English label shown above the locale-specific inputs. */
  label: string
  /** Require a value for every configured locale. @default false */
  required?: boolean
}

export type SanityStoragePopulateConfig = {
  /** @default 'default' */
  preset?: 'default' | 'full'
  /** Include palette, BlurHash and ThumbHash in the default projection. Defaults to false. */
  includeImageDetails?: boolean
  /**
   * Apply the selected projection on Local API (`find` / `findGlobal`) as well as REST nested populate.
   * Direct `GET /api/media/:id` still returns the full document for the admin editor.
   * @default true for the `default` preset
   */
  localPopulate?: boolean
}

export type {
  SanityStorageUploadMaxSizeConfig,
  SanityStorageUploadMaxSizeInput,
} from './uploadMaxSizeTypes'

export type SanityStorageCollectionOptions = {
  /**
   * `false` excludes the collection: no Sanity storage, fields, hooks, endpoints or admin changes.
   * @default true
   */
  enabled?: boolean
  /** Per-collection admin UX overrides (merged with plugin-level `admin`). */
  admin?: SanityStorageAdminOptions
  /**
   * Localized alt group (`alt.pl`, `alt.en`, …). Skipped if the collection already defines `alt`.
   * Defaults: `enabled: true`, `required: false` (including `collections.media: true` shorthand).
   */
  alt?: SanityStorageAltOptions
  /** Additional localized text groups, generated from Payload `localization.locales`. */
  localizedFields?: SanityStorageLocalizedField[]
  disableLocalStorage?: boolean
  prefix?: string
  disablePayloadAccessControl?: boolean
  preventDeleteWhenReferenced?: boolean
  populate?: SanityStoragePopulateConfig
  /**
   * Max upload size in bytes (`default` + optional `byType`). Merged with plugin-level `uploadMaxSize`; collection fields win per key.
   */
  uploadMaxSize?: SanityStorageUploadMaxSizeInput
  /**
   * Logical folder path for `sanity-plugin-media` (not a Media Library directory).
   * @default 'Payload'
   */
  folder?: SanityMediaFolderOption
}

/**
 * HTTP upload transport following the versioned Sanity upload ticket protocol.
 * The endpoint receives a signed ticket and raw file bytes. Keep `secret`
 * private to Payload and the trusted transport implementation.
 */
export type UploadTransport = {
  endpoint: string
  maxSizeBytes: number
  protocolVersion: 1 | 2
  secret: string
}

export type SanityStorageUploadConfig = {
  /** Optional direct-to-transport upload. Internal Sanity upload remains the default. */
  transport?: UploadTransport
}

export type SanityStoragePluginOptions = {
  /** Default admin UX for all configured upload collections (overridable per collection). */
  admin?: SanityStorageAdminOptions & {
    /** Default preview size for upload relationship fields. @default 'small' */
    previewSize?: import('./previewSize').PreviewSize
    /** Sanity project usage in the admin. Defaults to native admin and collection read access. */
    usage?:
      | boolean
      | {
          access?: SanityUsageAccess
          /** Published base quotas for a confirmed plan. Use quotas for add-ons or custom plans. */
          plan?: 'free' | 'growth'
          /** Project-specific included amounts in bytes, overriding the selected plan. */
          quotas?: SanityUsageQuotas
        }
  }
  projectId: string
  dataset: string
  token?: string
  apiVersion?: string
  /** Custom Sanity HTTP transport, for testing or network proxy configuration. */
  resolveFetch?: ClientConfig['resolveFetch']
  cdnBaseUrl?: string
  /**
   * `full` — Sanity uploads + adapter (default).
   * `fields-only` — inject Sanity fields without the storage adapter.
   * `off` — skip cloud-storage registration; collection hooks/endpoints still apply when configured.
   */
  mode?: SanityStorageMode
  /**
   * Upload collections to enable. Omit to discover eligible upload collections automatically.
   * `true` and `{}` enable with defaults; `false` or `enabled: false` exclude the collection.
   */
  collections?: Partial<Record<UploadCollectionSlug, boolean | SanityStorageCollectionOptions>>
  populate?: SanityStoragePopulateConfig
  sync?: SanityStorageSyncConfig
  /** SHA-1 deduplication on create (`mode: 'full'` only). Default `false` — set `dedupeUploads: true` to opt in. */
  dedupeUploads?: boolean
  preventDeleteWhenReferenced?: boolean
  /** Delete unreferenced Sanity assets in a dedicated dataset. @default true */
  deleteSanityAssets?: boolean
  /**
   * Max upload size in bytes for configured media collections (`default` + optional `byType` overrides).
   */
  uploadMaxSize?: SanityStorageUploadMaxSizeInput
  /** Logical Sanity folders by classified media type. Set `false` to disable folder assignment. */
  folders?: false | SanityMediaFolders
  /** Execution mode for Admin image and video operations. Defaults to browser. */
  processing?: ProcessingOptions
  /** Automatic media preparation for the plugin’s Payload admin upload in full storage mode. */
  optimization?: AssetOptimizationOptions
  upload?: SanityStorageUploadConfig
}
