# @klnap/payload-storage-sanity

Use Sanity for asset storage and its CDN while Payload remains the CMS for upload records, access control, relationships, and editorial workflows. Sanity Studio is not required.

## Storage

The plugin connects Payload upload collections to Sanity's Asset API. Payload owns each `Asset` document and its title, alt text, relationships, drafts, versions, and permissions. Sanity stores the file bytes and serves the assets through its CDN. Image resizing and format delivery use Sanity's Image API; video, audio, and other files are delivered as stored.

```bash
npm install @klnap/payload-storage-sanity
```

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'
import { buildConfig } from 'payload'

export default buildConfig({
  plugins: [
    sanityStorage({
      projectId: process.env.SANITY_PROJECT_ID!,
      dataset: process.env.SANITY_DATASET!,
      token: process.env.SANITY_API_TOKEN!,
    }),
  ],
})
```

The internal Sanity upload transport is the default. The plugin classifies new uploads as images,
videos, audio, or files and assigns them to configurable Sanity folders. Configure `collections`
to select upload collections or override folder paths. [Storage](./docs/storage.md)

Sanity dataset asset URLs are public, including assets in private datasets. Payload access rules protect Payload records but cannot make a known Sanity CDN URL private. See [asset ownership and delivery](./docs/asset-lifecycle.md#access-and-cdn-delivery) before storing sensitive files.

## Optional upload transports

Cloudflare and custom HTTP transports are optional ways to move browser upload bytes. Payload still authorizes and finalizes each upload, and the internal transport remains the default.

- [Cloudflare Worker transport](./docs/cloudflare-upload-transport.md)
- [Provider-independent HTTP upload protocol](./docs/configuration.md#http-upload-transport)

## Plugin API routes

Plugin endpoints use `/api/sanity-storage/` with Payload's default API base. If you configure
`routes.api`, the namespace follows that base. See the [endpoint list and upgrade notes](./docs/configuration.md#plugin-api-routes).

## Enhanced Media Management

The Payload admin offers justified, grid, and native list layouts, plus an enhanced Media Detail view
for images, video, audio, and files. The plugin registers its plain CSS automatically through
Payload's import map. Editors can use localized alt text and add localized captions or credits in
the collection configuration. Video and its poster share one focal point.

- **Images:** new admin uploads fit within 4096 px on the long edge by default. Images within the limit retain their original bytes. Sanity delivers the resized and format-negotiated variants requested by the frontend. Set `optimization: { image: false }` to keep full-resolution originals. [Image preparation and supported formats](./docs/media-admin.md#image-optimization)
- **Video:** the saved video remains a Sanity file asset. Editors can select a poster frame and save it with the document. Apply Changes prepares physical crops in a browser worker with WebCodecs. New admin video uploads fit within 1920 × 1080 in either orientation at up to 60 FPS by default. Set `optimization: { video: false }` to upload originals. Save uses the configured upload transport. [Configuration and codec limits](./docs/media-admin.md#video-optimization)
- **Documents** preview PDF in the browser's native viewer, TXT, JSON, XML and Markdown as text, and CSV as a table. Other formats retain file details and download. Audio uses its existing native player.
- **Editorial data:** Payload stores its native upload fields and editorial values. Sanity snapshots remain under `sanity.asset` and `poster.sanity.asset`. [Asset population](./docs/media-population.md)
- **Sanity Usage** adds a project-wide usage drawer to the collection toolbar. It uses the existing server-side Sanity token and native Payload permissions. [Setup and API coverage](./docs/sanity-usage.md)
- **References and deletion:** the default deletion guard checks supported Payload references, including drafts and historical versions. Deleting a Payload record never deletes its Sanity asset.

See the [Media admin guide](./docs/media-admin.md) for editor behavior, crop limits, poster workflow, and recovery details. See [failure semantics](./docs/FAILURE_SEMANTICS.md) for cross-system write and rollback behavior.

## Lifecycle and synchronization

Payload owns draft and version history. The plugin preserves the recorded asset, poster, and focal
point during supported version restores. Optional Sanity webhooks and reconcile endpoints can
refresh availability and handle upstream deletions. [Asset lifecycle](./docs/asset-lifecycle.md) · [Synchronization](./docs/configuration.md#synchronization)

## Consumers

The package exports framework-independent URL helpers from `/consumers` and typed `Asset`, `ImageAsset`, `VideoAsset`, `AudioAsset`, and `FileAsset` shapes. The populated relationship's `mimeType` is the format source; consumers do not need a separate `type` property.

### Next.js

Import `SanityImage` and `SanityVideo` from `/consumers/next`. Both accept a populated `Asset`. `SanityImage` uses the Sanity CDN loader and can render inline or as a background; `SanityVideo` uses the original file URL and native browser playback.

```tsx
import { type Asset, SanityImage, SanityVideo } from '@klnap/payload-storage-sanity/consumers/next'

export function ArticleMedia({ image, video }: { image: Asset; video: Asset }) {
  return (
    <>
      <SanityImage asset={image} sizes='100vw' />
      <div style={{ position: 'relative', aspectRatio: '16 / 9' }}>
        <SanityImage asset={image} fill sizes='100vw' />
      </div>
      <SanityVideo asset={video} controls playsInline preload='metadata' />
    </>
  )
}
```

For a custom CDN origin, set `cdnBaseUrl` on the component or create a scoped loader with `createSanityImageLoader`. The video component does not add image transformations to file URLs. Sanity file assets do not provide adaptive streaming, and playback depends on the browser's codec support. See [Next.js and other consumers](./docs/consumers.md).

### Other frameworks

Use `buildSanityImageUrl()` and `buildSanityVideoUrl()` from `/consumers` to resolve supported asset URLs without the React components. `buildSanityImageUrl()` adds Sanity image transformations; `buildSanityVideoUrl()` returns the original video URL.

## Examples

- [Payload sandbox](./examples/payload-sandbox): manual integration with PostgreSQL and a disposable Sanity dataset.
- [Next.js consumer](./examples/next-consumer): reads the Payload **Frontend Playground** global and previews its selected image and video as regular media and backgrounds. Run `bun run dev` from the package root or `examples/payload-sandbox` to start the sandbox and consumer apps.

## Documentation

- [PostgreSQL upgrade for existing installations](./docs/migrations/postgres-upgrade.md)
- [Configuration and public API](./docs/configuration.md)
- [Storage](./docs/storage.md)
- [Media admin UI](./docs/media-admin.md)
- [Asset population shape](./docs/media-population.md)
- [Consumers](./docs/consumers.md)
- [References and deletion guard](./docs/references.md)
- [Asset lifecycle and public CDN access](./docs/asset-lifecycle.md)
- [Failure semantics](./docs/FAILURE_SEMANTICS.md)
- [Cloudflare upload transport](./docs/cloudflare-upload-transport.md)
- [Troubleshooting](./docs/TROUBLESHOOTING.md)
- [Security policy](https://github.com/klnap/payload-storage-sanity/blob/main/SECURITY.md)

## Compatibility

| Dependency                                            | Supported version                       |
| ----------------------------------------------------- | --------------------------------------- |
| Payload, `@payloadcms/ui`, `@payloadcms/translations` | `>=3.94.1 <4`                           |
| React and React DOM                                   | `^19.3.1`                               |
| `@sanity/client`                                      | `>=6 <9`                                |
| Next.js consumer (optional)                           | `>=16.4.5 <17`                          |
| Node.js                                               | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |

The package is ESM only. The root, `/consumers`, `/client`, and `/folders` entries work in plain Node.js ESM. `/consumers/next` requires Next.js, and `/admin` requires Payload's bundler because it imports CSS. See [Configuration](./docs/configuration.md) for optional peers and setup details.

## License

[MIT](./LICENSE)
