# @klnap/payload-storage-sanity

A media plugin for Payload CMS that stores assets in Sanity Content Lake, adds media editing to
Payload Admin, and provides frontend helpers for delivery through Sanity's CDN.

## Why use it?

Keep your media records, permissions, relationships, and editorial workflow in Payload. Use Sanity
for managed asset storage and on-demand image delivery. Editors can prepare and preview media in
the same admin they use for content. Sanity Studio is optional.

## Installation

In an existing Payload app:

```sh
npm install @klnap/payload-storage-sanity
```

This documentation describes the current source, including changes planned for 0.4.0. If you use
an earlier release, read the documentation at its Git tag. For existing 0.3.x installations, see
the [upgrade guide](./docs/migrations/upgrade.md).

## Quick start

Create a Sanity project and dataset, then set `SANITY_PROJECT_ID`, `SANITY_DATASET`, and
`SANITY_API_TOKEN` in the Payload server environment. The token must have write access to the
target dataset. Add the plugin to your existing Payload config. This example explicitly selects
an existing upload-enabled collection named `media`.

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'

export const mediaStorage = sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  collections: { media: true },
})
```

Add `mediaStorage` to the config's `plugins` array. If the collection does not yet exist, add
`{ slug: 'media', upload: true, fields: [] }` to your collections. Apply the schema changes with
your Payload database workflow, then regenerate the admin import map and types from the app:

```sh
npx payload generate:importmap
npx payload generate:types
```

Upload a file through the **Media** collection to get started. The default internal transport
requires only the Payload app and Sanity.

**Delivery access.** Treat dataset asset URLs as public, including assets in private datasets.
Payload access rules protect media records. Anyone who knows a direct Sanity CDN URL can fetch
the file. [Asset delivery and access](./docs/asset-lifecycle.md#access-and-cdn-delivery)

## Media management

Browse justified, grid, or list layouts. Use Payload's upload and selection controls, edit images
and videos, set focal points, and select a video poster frame. The detail view also previews audio
and supported documents, shows references, and exposes configured localized editorial fields.
**Apply Changes** stages crop, focal point, and poster edits. **Save** persists them.
[Media management guide](./docs/media-admin.md)

## Asset optimization

In full storage mode, new and replacement Admin uploads use up to 4096 px on the long edge for
images and Full HD bounds at up to 60 FPS for video. Compliant files retain their original bytes.
Processing runs in the browser. Configure the limits or opt out per type or globally.
[Defaults and format support](./docs/asset-optimization.md)

## Upload transports

Internal uploads send bytes through Payload. The optional Cloudflare Worker sends browser upload
bytes directly to Sanity while Payload still authorizes and finalizes the save. You can also
implement the HTTP transport protocol on your own infrastructure.
[Choose a transport](./docs/upload-transports.md)

## Frontend integration

Use `SanityImage` and `SanityVideo` with populated `Asset` values in Next.js, or use the standalone
URL builders in another framework. Sanity delivers image variants on demand and serves ordinary
video files at their stored bitrate. [Frontend integration](./docs/consumers.md)

## Documentation

| Guide | Covers |
| --- | --- |
| [Configuration and public API](./docs/configuration.md) | Collections, upload limits, folders, endpoint paths, and exports |
| [Media management](./docs/media-admin.md) | Gallery, upload previews, editing, references, and Storage Usage |
| [Asset optimization](./docs/asset-optimization.md) | Browser processing, defaults, overrides, and codec limits |
| [Upload transports](./docs/upload-transports.md) | Internal, Cloudflare, and custom uploads |
| [Frontend integration](./docs/consumers.md) | Components, URL helpers, and mixed media examples |
| [Architecture and lifecycle](./docs/asset-lifecycle.md) | Data ownership, delivery access, synchronization, and failure boundaries |
| [Image processing without Sharp](./docs/architecture/sharp-free.md) | Browser, CDN, Payload, and runtime responsibilities |
| [Upgrading](./docs/migrations/upgrade.md) | Application changes, PostgreSQL migration, and rollback |
| [Troubleshooting](./docs/TROUBLESHOOTING.md) | Uploads, synchronization, and recovery |

## Requirements and limitations

| Dependency | Package range |
| --- | --- |
| Payload, `@payloadcms/ui`, `@payloadcms/translations` | `>=3.94.1 <4` |
| React and React DOM | `^19.3.1` |
| `@sanity/client` | `>=6 <9` |
| Next.js consumer (optional) | `>=16.4.5 <17` |
| Node.js | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |

The package is ESM. External HTTP transports require Payload's PostgreSQL adapter with transaction
support. Saving video posters also requires PostgreSQL transaction locks. Browser processing
depends on format, codec, and device support. REST and Local API
uploads use the supplied file. Sanity and your hosting provider impose their own request limits.
[Upload limits](./docs/upload-transports.md#limits)

## Development

The repository includes a Payload sandbox and a Next.js consumer example. Run `bun run dev` from
a source checkout after completing its setup. [Contributing and local checks](./CONTRIBUTING.md)

[MIT License](./LICENSE)
