# Configuration and public API

`sanityStorage()` registers Sanity through Payload's native cloud-storage plugin. It expects existing
Payload upload collections; it does not create media collections or replace their relationships.

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'

sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  collections: {
    media: {
      folder: {
        image: 'website/images',
        video: 'website/videos',
        audio: 'website/audio',
        file: 'website/files',
      },
      alt: { required: true },
    },
  },
  folders: {
    image: 'Payload/images',
    video: 'Payload/videos',
    audio: 'Payload/audio',
    file: 'Payload/files',
  },
})
```

## Plugin options

Import `sanityStorage` and `SanityStorageOptions` from the package root.

| Option | Default | Purpose |
| --- | --- | --- |
| `projectId` | required | Sanity project ID. |
| `dataset` | required | Sanity dataset for uploaded assets. |
| `token` | required in `full` mode | Server-side Sanity write token. |
| `apiVersion` | `2026-01-01` | Sanity API version for client requests. |
| `cdnBaseUrl` | Sanity CDN | Origin that serves Sanity assets in place of `cdn.sanity.io`, for example a proxy. Sanity URLs move to this origin; image transformations apply to image paths. |
| `resolveFetch` | — | Custom Sanity client transport. |
| `collections` | automatic discovery | Explicit upload collections to configure. |
| `admin` | gallery enabled | Default admin options for configured collections. |
| `populate` | `preset: 'default'` | Default or full media relationship response. |
| `mode` | `'full'` | Cloud storage and field registration mode. |
| `dedupeUploads` | `false` | Reject duplicate media creates by SHA-1. |
| `preventDeleteWhenReferenced` | `true` | Protect referenced Payload media rows. |
| `deleteSanityAssets` | `true` | Queue safe post-commit cleanup in a dedicated Sanity dataset. Set `false` for shared datasets or uncertain ownership. Requires PostgreSQL transactions. |
| `optimization.image` | 4096 px long edge in full mode | Browser preparation for new and replacement photos. Set `optimization: { image: false }` to keep full-resolution originals. [Image settings and limits](./asset-optimization.md#images). |
| `optimization.video` | 1920 × 1080 bounds, 60 FPS in full mode | Browser preparation for new and replacement admin videos. Set `optimization: false` or `optimization: { video: false }` to keep originals. See [settings and limits](./asset-optimization.md#video). |
| `uploadMaxSize` | Payload default | Global maximum and optional media-type upload limits. |
| `upload.transport` | internal Sanity upload | Optional direct-to-HTTP-transport upload using the versioned ticket protocol. |
| `folders` | media-type defaults | Global logical folder paths; set `false` to disable assignment. |
| `sync` | disabled | Sanity webhook and reconcile routes. |

`mode: 'full'` uploads files to Sanity and registers the cloud-storage adapter. `fields-only` disables cloud storage and keeps Sanity fields and hooks. `off` disables cloud-storage registration; selected collections may still receive Sanity fields, hooks, and routes. Automatic media
preparation and external transports require `full` mode. Passing active settings for either
outside `full` raises a configuration error.

`token` is optional in the TypeScript contract for modes that do not upload. In the default `full` mode, startup validation requires a non-empty token. Keep it server-only.

Set partial image and video overrides directly under `optimization`. The two options are
independent. Use a per-type `false` or `optimization: false` to disable automatic preparation.
See [asset optimization](./asset-optimization.md) for examples and all accepted values.

## Plugin API routes

These routes use Payload's default `/api` base. If the host sets `routes.api` to `/cms-api`, for
example, the ticket URL becomes `/cms-api/sanity-storage/upload/tickets`.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/sanity-storage/upload/tickets` | Authorize a direct upload |
| `POST` | `/api/sanity-storage/upload/claim` | Record a transport's claim |
| `POST` | `/api/sanity-storage/poster/{collection}/{id}` | Save a poster for a video |
| `GET` | `/api/sanity-storage/video/source/{collection}/{id}` | Read video bytes for the Admin editor |
| `GET` | `/api/sanity-storage/usage` | Read project-wide storage and bandwidth |
| `GET` | `/api/sanity-storage/usage/{collection}/{id}` | List references to a media record |
| `POST` | `/api/sanity-storage/sync/webhook` | Receive signed Sanity events |
| `POST` | `/api/sanity-storage/sync/reconcile` | Reconcile selected Payload records |
| `POST` | `/api/sanity-storage/assets/reconcile` | Retry pending and retained Sanity asset cleanup records |

Availability follows the existing upload, media, and sync configuration. Payload retains its native
collection routes. The `sanity-storage` collection slug is reserved while plugin routes are enabled.
The cleanup reconciliation route uses the default access policy for Payload's admin auth collection.

For changes from earlier releases, see the [upgrade guide](./migrations/upgrade.md).

## HTTP upload transport

See [upload transports](./upload-transports.md) for the default internal path, Cloudflare setup,
and the signed custom HTTP contract.

## Collection selection

Omit `collections` to discover all upload collections that have no existing storage adapter. Automatic discovery skips collections that already use another adapter.

When you pass `collections`, only its enabled entries are selected. `true`, `{}`, and an options object without `enabled: false` enable a collection. `false` and `{ enabled: false }` exclude it. An empty map selects no collections. Every key must name an existing Payload collection, including disabled entries.

An explicitly enabled collection must have `upload` enabled. In `full` mode, an enabled collection with an existing adapter fails configuration rather than replacing it. A later plugin that replaces Sanity's adapter also fails during Payload initialization. Preserve the order and avoid configuring multiple storage plugins for the same collection.

`collections` is typed as `Partial<Record<UploadCollectionSlug, ...>>`. Payload's generated type augmentation narrows valid keys to upload collection slugs. Generate Payload types after changing collection configuration.

## Collection options

| Option | Default | Purpose |
| --- | --- | --- |
| `enabled` | `true` | Disable this collection's Sanity storage, fields, hooks, and admin changes. |
| `folder` | media-type defaults | Exact path, `false`, or per-type folder overrides for new assets. |
| `alt.enabled` | `true` | Add an alt field/group unless the collection already has `alt`. |
| `alt.required` | `false` | Require non-empty text for each locale. |
| `localizedFields` | `[]` | Add independent localized text groups for the Payload content locales. |
| `populate.preset` | `'default'` | Normalize eligible populated relations or return full media documents. |
| `populate.localPopulate` | `true` for default preset | Apply the default preset to Local API reads. |
| `populate.includeImageDetails` | `false` | Include palette, BlurHash and ThumbHash in the normalized asset and poster. |
| `admin.gallery` | `true` | Replace Payload's list view with the plugin gallery unless the collection already has its own list view. Set `false` to keep the native table. |
| `admin.uploadBusyShield` | `true` | Block edits while media bytes are uploading. |
| `admin.titleInput` | `true` | Show the plugin-managed title input when the collection has no title field. Set `false` to omit it for every file type. |
| `admin.videoPlayer` | `'native'` | Use `'next-video'` to render the detail preview with the YouTube theme. Requires the optional `next-video` and `player.style` packages. |
| `uploadMaxSize` | plugin-level setting | Override upload-size limits for this collection. |
| `preventDeleteWhenReferenced` | plugin-level setting | Override the Payload relationship delete guard. |
| `prefix` | Payload adapter default | Native cloud-storage object prefix, not a Sanity folder. |
| `disableLocalStorage` | `true` | Payload cloud-storage option; the plugin disables local file copies. |
| `disablePayloadAccessControl` | `true` | Payload cloud-storage option; direct CDN URLs bypass Payload's file-delivery access-control proxy. |

The plugin keeps native settings such as crop, focal point, MIME type and upload limits. It
disables Payload image derivatives for managed collections. See
[image processing without Sharp](./architecture/sharp-free.md).

Declare extra localized text fields per collection with `localizedFields`. Each entry requires a unique `name` and display `label`, and can set `required: true` to require a value in every configured Payload content locale. For example, `localizedFields: [{ name: 'caption', label: 'Caption' }, { name: 'credit', label: 'Credit' }]` creates groups shaped like `{ caption: { en: '…', pl: '…' } }`. This requires `localization.locales`; configured field names must not already exist in the collection or be plugin-managed names. These are Payload metadata fields and do not modify Sanity asset metadata. Locale inputs use the full editor width. Full-width dividers separate the built-in alt group and each generated localized field group. Existing fields are never silently converted.

Set `disablePayloadAccessControl: false` when generated file URLs must pass through Payload's delivery route. This does not make the underlying Sanity CDN URL private; any exposed direct CDN URL remains publicly accessible.

## Folders

`folders` accepts `false` or paths for `image`, `video`, `audio`, `file`, and the technical `poster` role.
Defaults are `Payload/images`, `Payload/videos`, `Payload/audio`, `Payload/files`, and
`Payload/videos/_posters`. There is no documents category. Collection `folder` accepts `false`, one exact
path for every category, or a per-type map.
`folders: false` disables assignment even when a collection sets a path. Otherwise collection overrides
win over global overrides and defaults; category values can also be `false`.

The plugin creates missing `media.folder` documents and assigns new assets through `opt.media.folder`.
A string collection folder is used as that exact path for every category. Poster paths resolve from the
collection poster override, global poster override, then the effective video folder plus `/_posters`. If
video folder assignment is disabled and no poster override exists, poster assignment is disabled. The
plugin does not move existing assets when options change or reassign a shared or deduplicated asset.

These folders use the `sanity-plugin-media` model, not Sanity Media Library folders. Install `sanity-plugin-media >=6.1.0` only if users need to browse the hierarchy in Sanity Studio. Uploads and CDN delivery do not require Studio.

For assets uploaded outside this Payload adapter, `@klnap/payload-storage-sanity/folders` exports `assignSanityAssetFolder(client, assetId, folderPath)`. It creates missing folders and assigns the asset without changing an existing folder assignment.

## Populate behavior

The `default` preset normalizes only eligible populated media relationships. `full` keeps full media
documents; `localPopulate` controls whether default normalization also applies to Local API reads.
See [Media Population](./media-population.md) for response fields, eligibility, depth, and examples.

## Upload size limits

Use Payload's native upload limits unless you need a plugin-level per-media-kind cap. `uploadMaxSize` has a
`default` byte limit and optional `byType` overrides for `image`, `video`, `audio`, and `file`. Collection
values override plugin values per key. The plugin raises Payload's global multipart cap to the largest
configured limit, then validates each selected media collection separately.

Classification checks bounded file signatures when available, then recognized MIME types and a fixed
extension map. It chooses storage handling and folder policy; it is not security validation. MIME types and
extensions remain caller-controlled hints. Unknown files stay `file` when Payload permits the upload.
Browser playback and Sanity image transformation support are separate classification facts.

## Synchronization

`sync` is optional. Enabling it adds webhook and reconcile endpoints under `/api/sanity-storage/sync` by default.

| Option | Default | Purpose |
| --- | --- | --- |
| `enabled` | `false` | Register sync endpoints. |
| `webhook.secret` | required when enabled | HMAC secret for raw Sanity webhook bodies. |
| `webhook.collection` | selected media collection | Override the collection used for sync updates. |
| `webhook.maxBodySizeBytes` | `262144` | Maximum raw webhook body size. |
| `reconcile` | enabled | Register a protected batch reconcile endpoint; set `false` to disable. |
| `reconcile.collection` | selected media collection | Override collection used by reconcile. |
| `onDeleted` | `'mark'` | Mark media unavailable or delete the Payload row after a Sanity deletion event. |
| `access` | admin auth collection | Authorize reconcile requests. |

The webhook verifies an HMAC over the raw request body and requires the payload to identify the exact configured project and dataset. Configure a Sanity GROQ-powered webhook projection with this event shape (the `ids` arrays can contain the single changed ID for each document event):

```groq
{
  "projectId": sanity::projectId(),
  "dataset": sanity::dataset(),
  "ids": {
    "created": select(before() == null && after() != null => [_id], []),
    "deleted": select(before() != null && after() == null => [_id], []),
    "updated": select(before() != null && after() != null => [_id], [])
  }
}
```

Do not use a wildcard-dataset webhook for multiple projects or datasets with this endpoint. Sanity may retry webhooks; handlers must remain idempotent. Sync never deletes remote assets.

## Global admin settings

`admin.previewSize` defaults to `'small'`. It takes `'small'`, `'medium'`, `'large'` or pixel
dimensions, and an individual upload field can override it. The global gallery, upload busy
shield, title and video player settings use the defaults in [collection options](#collection-options).

The project usage drawer is enabled by default for users with the required Payload permissions.
Set `admin.usage: false` to disable it, or use `admin.usage: { access, plan, quotas }` to configure
permission and capacity reporting. See [Sanity Usage](./sanity-usage.md) for supported keys,
metrics and token permissions.

## Admin styles

The plugin registers a Payload admin provider through the import map. The provider imports the
packaged plain CSS, so the standard integration needs no stylesheet import, CSS framework, or
host build configuration. Regenerate the Payload import map after upgrading. The explicit
`@klnap/payload-storage-sanity/styles/admin.css` entry is available for custom integrations.

## Public package entries

- `@klnap/payload-storage-sanity`: `sanityStorage`, configuration and asset types, plus
  [`createPopulate` and `fullPopulate`](./media-population.md#explicit-selection-helpers).
- `@klnap/payload-storage-sanity/consumers`: `Asset`, `ImageAsset`, `VideoAsset`, `AudioAsset`, `FileAsset`, and framework-independent image and video URL builders.
- `@klnap/payload-storage-sanity/consumers/next`: `SanityImage`, `SanityVideo`, image component factory, and scoped image-loader helpers.
- `@klnap/payload-storage-sanity/consumers/next/loader`: default loader required by Next.js `images.loaderFile`.
- `@klnap/payload-storage-sanity/client`: `createSanityClient`, `SanityClientConfig`, and
  `SANITY_IMAGE_METADATA_EXTRACT`, the metadata extraction keys used for image uploads.
  Use the client when building URLs from bare Sanity references.
- `@klnap/payload-storage-sanity/folders`: folder assignment for assets uploaded outside the Payload adapter.
- `@klnap/payload-storage-sanity/admin`: admin components and styles referenced by Payload's import map. Consumed through Payload's bundler, not imported directly from Node.js.
- `@klnap/payload-storage-sanity/admin/video`: optional `next-video` admin preview integration.
- `@klnap/payload-storage-sanity/upload-protocol`: ticket and receipt helpers for custom transports.
- `@klnap/payload-storage-sanity/cloudflare-transport`: Payload-side Cloudflare transport configuration.
- `@klnap/payload-storage-sanity/cloudflare`: Cloudflare Worker handler.
- `@klnap/payload-storage-sanity/styles/admin.css`: Optional explicit stylesheet import for custom admin integrations.
- `payload-storage-sanity`: CLI for scaffolding and updating a Cloudflare transport project. See the [Worker guide](./cloudflare-upload-transport.md).

Internal lifecycle, metadata, folder-assignment, and synchronization functions are not public APIs.
