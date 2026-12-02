# @klnap/payload-storage-sanity

Store Payload media files in Sanity Content Lake. Payload remains the source of media records, access control, relationships, drafts and versions; Sanity stores and serves the asset bytes.

## Features

- Sanity-backed Payload upload collections with native asset snapshots.
- Image and video asset management, plus audio and generic files.
- Native media metadata, editor-applied crops, focal points and video posters.
- Reference-aware, post-commit asset cleanup coordinated through PostgreSQL.
- Optional Cloudflare Worker upload transport.
- Framework-neutral asset utilities and optional Next.js media consumers.

## Install

```sh
bun add @klnap/payload-storage-sanity
# or
npm install @klnap/payload-storage-sanity
```

Requirements: Node.js `^22.23.5`, `^24.22.3` or `>=26.13.1`; Payload and its UI/translation packages `>=3.94.1 <4`; React and React DOM `^19.3.1`; and `@sanity/client >=6 <9`.

Automatic cleanup requires Payload's PostgreSQL adapter. `deleteSanityAssets` defaults to `true`; use a dedicated dataset and coordinate writers through this plugin. Set `deleteSanityAssets: false` when asset ownership is shared or uncertain. Keep the Sanity write token on the server.

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'

sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  collections: { media: true },
})
```

Add the plugin to an existing Payload configuration and upload collection. Configure `@payloadcms/db-postgres` in the host app when automatic cleanup is enabled. See [operations](./docs/operations.md) before enabling deletion or upgrading an existing schema.

## Frontend

The framework-neutral `@klnap/payload-storage-sanity/consumers` entry exports asset types and URL helpers. The optional `@klnap/payload-storage-sanity/consumers/next` entry provides `SanityImage`, `SanityVideo` and `SanityImageOrVideo`. Image consumers need Next.js `>=16.4.5 <17`. Video consumers also need `next-video >=2.8 <3` and `player.style >=0.3 <1`; storage-only and image-only consumers do not need those video peers.

```tsx
import { SanityImage, SanityVideo, SanityImageOrVideo } from '@klnap/payload-storage-sanity/consumers/next'

<SanityImage asset={image} sizes="100vw" />
<SanityVideo asset={video} preload="none" controls />
<SanityImageOrVideo asset={media} fill sizes="(max-width: 768px) 100vw, 33vw" video={{ mode: 'background' }} />
```

See [frontend usage](./docs/frontend.md) for responsive images, poster configuration, crop and focal positioning, and loading behavior.

## Asset lifecycle and security

Sanity and PostgreSQL do not share an atomic transaction. Cleanup is recorded in the Payload transaction and runs after commit. Unknown remote deletion outcomes fail closed until an operator has positive evidence to resolve the exact outbox record; see the [recovery procedure](./docs/operations.md#resolve-an-unknown-deletion-with-positive-evidence).

Sanity CDN URLs are publicly fetchable by anyone who knows them, including URLs from private datasets. Payload access rules do not make a direct CDN URL private. Standard Sanity video assets are files, not adaptive streams; playback depends on browser codec support.

## Performance and compatibility

Images use Next.js responsive selection with Sanity CDN transformations. Video preload and poster loading are independent. See the [measured frontend observations](./docs/performance.md); laboratory results are not field Web Vitals or universal guarantees.

This package is ESM. Browser-side media preparation is an Admin convenience, not a server-side validation boundary. See the [security policy](https://github.com/klnap/payload-storage-sanity/blob/main/SECURITY.md), [changelog](./CHANGELOG.md) and [MIT license](./LICENSE).
