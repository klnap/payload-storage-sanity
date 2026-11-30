# @klnap/payload-storage-sanity

Store Payload CMS media in Sanity while Payload keeps ownership of media documents, permissions,
relationships, drafts, versions, and editorial metadata. Sanity stores the binary assets and serves them
through its CDN. Sanity Studio is not required.

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'

plugins: [
  sanityStorage({
    projectId: process.env.SANITY_PROJECT_ID!,
    dataset: process.env.SANITY_DATASET!,
    token: process.env.SANITY_API_TOKEN!,
  }),
]
```

## Storage architecture

Payload manages content, relationships, and media records. Sanity stores the files and delivers them
through its CDN, including image transformations. This plugin connects the two: Payload stays the media
workspace, and Sanity stores and serves the assets. Sanity Studio is not required.

See [asset ownership and delivery](./docs/asset-lifecycle.md) for the full model, CDN access behavior,
and cross-system lifecycle limits.

## Installation and configuration

```bash
bun add @klnap/payload-storage-sanity
```

```bash
npm install @klnap/payload-storage-sanity
```

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'

plugins: [
  sanityStorage({
    projectId: process.env.SANITY_PROJECT_ID!,
    dataset: process.env.SANITY_DATASET!,
    token: process.env.SANITY_API_TOKEN!,
  }),
]
```

Uploads use the internal Sanity transport by default. The complete options, upload limits, folder
precedence, and database requirements are in [configuration](./docs/configuration.md).

## Optional upload transports

For supported browser uploads, you can configure a signed HTTP transport. The core plugin retains
authorization and finalization; the transport moves bytes to Sanity. Use the optional
[Cloudflare Worker](./docs/cloudflare-upload-transport.md) or implement the provider-agnostic
[versioned HTTP protocol](./docs/configuration.md#http-upload-transport). Cloudflare is optional and is
not storage or a CDN replacement.

The Cloudflare initializer writes to `workers/payload-sanity-storage/` by default. It reuses an existing
`workers` directory, refuses unrelated non-empty target directories, preserves customized files on
repeated runs, and checks for Worker-name collisions.

## Enhanced Media Management

The Payload admin gallery keeps justified, grid, and native list layouts, view preferences, selection,
bulk actions, filtering, pagination, and Payload permissions. Visual image and video tiles remain
full-bleed and show a persistent media-type indicator. Other files keep file artwork and filenames.

The individual media view covers images, video, audio, and files while keeping Payload's Asset and
References workflows. See [Media admin UI](./docs/media-admin.md) for gallery, preview, crop, focal-point,
and poster frame workflows.

Localized `alt` is generated from Payload's content locales. Add other Payload-owned localized text fields
such as captions and credits with the collection's `localizedFields` option; see
[configuration](./docs/configuration.md#collection-options).

Images and video posters use one normalized focal point. Image crop uploads physically cropped bytes as
a new Sanity asset and changes the active Payload reference. The old asset and any previously exposed URL
may remain accessible; physical cropping is not guaranteed secure redaction.

The enhanced image crop uses browser image decoding and Canvas; the plugin does not require Sharp or
native image binaries for that editor operation. Video crop uses Mediabunny and WebCodecs in a
lazy-loaded browser worker, creating a new MP4/H.264 asset and a poster from the same cropped frame.
These operations depend on browser codecs, CORS for existing Sanity video URLs, memory, and documented
input/output limits. On PostgreSQL, the API can crop existing Sanity images without Sharp using
the Sanity Image Pipeline and the existing upload lifecycle. Other native Payload byte transformations
require host Sharp.
See [processing limits and crop behavior](./docs/media-admin.md#crop).

## Editorial lifecycle and references

Payload remains responsible for drafts, versions, relationships, access control, and finalization.
Deletion protection checks supported Payload references—including historical versions—before deleting a
media document. The References view shows usages the current editor is allowed to read. This helps prevent
breaking content and avoids disclosing restricted documents. See [References](./docs/references.md) and
[failure semantics](./docs/FAILURE_SEMANTICS.md).

## Consumers

Consumers are an additional package capability. `MediaAsset` is the canonical populated media type.
`SanityImage` and `SanityVideo` accept it directly; validation stays inside the components.

Render an image or native video in Next.js:

```tsx
import {
  SanityImage,
  SanityVideo,
  type MediaAsset,
} from '@klnap/payload-storage-sanity/consumers/next'

export function Hero({ media }: { media: MediaAsset }) {
  return <SanityVideo asset={media} objectFit='cover' autoPlay muted loop playsInline />
}
```

`SanityVideo` plays the original Sanity file URL in the browser and uses the active poster when
available. Sanity file assets do not provide adaptive streaming or guaranteed browser playback. See
[Consumers](./docs/consumers.md) for custom CDN configuration and framework-independent URL helpers.

## Detailed guides

- [Manual Payload sandbox](./examples/payload-sandbox): run the package in a local Payload app with PostgreSQL and a disposable Sanity dataset.
- [Storage](./docs/storage.md): collections, folders, deduplication, and size limits.
- [Media admin UI](./docs/media-admin.md): gallery, detail view, crop, focal point, and alt text.
- [References](./docs/references.md): the deletion guard and the References tab.
- [Consumers](./docs/consumers.md): Next.js, custom CDN origins, and image URLs outside Next.js.
- [Media population](./docs/media-population.md): what populated relationships return.
- [Cloudflare upload transport](./docs/cloudflare-upload-transport.md): initialize and safely configure the optional Worker.

## Configuration

The most-used options are below. The complete list is in [configuration](./docs/configuration.md).

| Option                          | Default         | Purpose                                                     |
| ------------------------------- | --------------- | ----------------------------------------------------------- |
| `projectId`, `dataset`, `token` | required        | Sanity project, dataset, and write token.                   |
| `collections`                   | automatic       | Upload collections to store in Sanity, with folders.        |
| `admin.gallery`                 | `true`          | Use the gallery where the native list would otherwise show. |
| `dedupeUploads`                 | `false`         | Reject duplicate uploads by SHA-1 hash.                     |
| `uploadMaxSize`                 | Payload default | Upload size limit in bytes, optionally by media kind.       |
| `preventDeleteWhenReferenced`   | `true`          | Block deleting media still referenced by Payload content.   |
| `sync.enabled`                  | `false`         | Enable the Sanity webhook and reconcile endpoints.          |
| `cdnBaseUrl`                    | `cdn.sanity.io` | Origin that serves Sanity assets, for example a CDN proxy.  |

Asset access is public. Sanity CDN URLs are public for ordinary dataset assets. Read
[asset access](./docs/asset-lifecycle.md#access-and-cdn-delivery) before storing sensitive files.

## Compatibility

| Requirement                                               | Supported versions                      |
| --------------------------------------------------------- | --------------------------------------- |
| Payload, `@payloadcms/ui`, and `@payloadcms/translations` | `>=3.94.1 <4`                           |
| React and React DOM                                       | `^19.3.1`                               |
| `@sanity/client`                                          | `>=6 <9`                                |
| Next.js consumer (optional)                               | `>=16.4.5 <17`                          |
| Node.js                                                   | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |

### Module format

The package is ESM only. These entries import in plain Node.js ESM, without a bundler:

- `@klnap/payload-storage-sanity` (plugin)
- `@klnap/payload-storage-sanity/consumers`
- `@klnap/payload-storage-sanity/client`
- `@klnap/payload-storage-sanity/folders`

These entries need a framework or bundler:

- `@klnap/payload-storage-sanity/consumers/next` and `/consumers/next/loader` import `next/image`, so Next.js must be
  installed. Their modules are not usable from a standalone Node.js script.
- `@klnap/payload-storage-sanity/admin` imports a stylesheet, so Node.js cannot load it directly. Payload's import map and bundler consume it.

Verified with a local build: plain `node` ESM imports succeed for the root, `/consumers`, `/client`, and `/folders`
entries. Import `/consumers/next` in a Next.js app, and `/admin` through Payload's build.

## Documentation

- [Configuration and public API](./docs/configuration.md)
- [Storage](./docs/storage.md)
- [Media admin UI](./docs/media-admin.md)
- [References and deletion guard](./docs/references.md)
- [Asset ownership, delivery, and lifecycle](./docs/asset-lifecycle.md)
- [Consumers](./docs/consumers.md)
- [Media population](./docs/media-population.md)
- [Cloudflare upload transport](./docs/cloudflare-upload-transport.md)
- [Failure semantics](./docs/FAILURE_SEMANTICS.md)
- [Troubleshooting](./docs/TROUBLESHOOTING.md)
- [Security policy](https://github.com/klnap/payload-storage-sanity/blob/main/SECURITY.md)

## License

[MIT](./LICENSE)
