# @klnap/payload-storage-sanity

## Introduction

Sanity-backed storage, enhanced media management, browser-side media processing, and CDN delivery for Payload CMS.

Store your assets in Sanity while managing, editing, and organizing them directly in Payload — without requiring Sanity Studio or Sharp.

## Features

- **Storage & Delivery:** Sanity asset storage, global Asset CDN, on-demand image transformations, and configurable media folders.
- **Media Management:** justified gallery, grid and native list layouts, media type filters, Payload bulk upload, and configurable upload field previews.
- **Image Editing:** physical crop, aspect ratio presets, and focal point.
- **Video Editing:** physical crop, native video preview, poster frame selection, and a focal point shared by video and poster.
- **Asset Optimization:** automatic image resizing and video preparation in the browser before upload.
- **Document Previews:** PDF, TXT, JSON, CSV, XML, and Markdown in the media detail view.
- **Upload Transports:** internal Payload upload, optional Cloudflare Worker, and custom HTTP transport.
- **Asset Lifecycle:** reference protection, safe automatic Sanity cleanup, version restoration, and synchronization.
- **Storage Monitoring:** project level Sanity storage and bandwidth usage in Payload Admin.
- **Frontend Integration:** normalized asset types, image and video URL helpers, and React/Next.js components.

## Installation

Install the package in an existing Payload application:

```sh
npm install @klnap/payload-storage-sanity
```

The examples and guides in this branch describe the integrated source planned for **0.4.0**. Check the installed package version before using APIs documented here. For an existing 0.3.x installation, use the [upgrade guide](./docs/migrations/upgrade.md).

## Quick Start

Set these server-side environment variables:

```dotenv
SANITY_PROJECT_ID=your-project-id
SANITY_DATASET=production
SANITY_API_TOKEN=your-server-side-write-token
```

This example assumes an upload-enabled collection named `media`. If needed, add `{ slug: 'media', upload: true, fields: [] }` to the `collections` array in your existing `buildConfig`.

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'

export const sanityStoragePlugin = sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  collections: { media: true },
})
```

Add `sanityStoragePlugin` to the `plugins` array in your existing `buildConfig`. Keep the Sanity token on the server. Run `npx payload generate:importmap` and `npx payload generate:types` after adding the plugin, then upload an asset through the Media collection. The plugin registers its plain CSS automatically and uses the internal upload transport by default. This setup does not require Sanity Studio, Cloudflare, or Sharp as a plugin dependency.

**Access note:** Sanity Content Lake asset URLs are publicly fetchable by anyone who knows the URL, including assets in private datasets. Payload access rules protect Payload records but do not make a direct Sanity CDN URL private. [Asset delivery and access](./docs/asset-lifecycle.md#access-and-cdn-delivery)

## Media Management

The Payload Admin media gallery adds justified rows that preserve tile proportions, a uniform grid, a media type filter, and Payload's native list view. Payload's bulk upload and selection controls remain available. The detail view brings together previews, references, editable title and alt text, and configured localized fields. Upload fields can use plugin previews sized for the surrounding form.

Images, videos, and audio use browser playback or image previews. PDF, TXT, JSON, CSV, XML, and Markdown have bounded detail previews. The plugin uses Payload controls and isolated plain CSS that follows Payload's admin theme.

<!-- Screenshot placement: media gallery, mixed media filter, detail view, and upload field previews. Add supplied images under docs/assets before adding Markdown image links. -->

See [media management](./docs/media-admin.md) for editor and preview behavior, and [Storage Usage](./docs/sanity-usage.md) for the project usage drawer.

## Image & Video Editing

The image editor applies a physical crop, with aspect ratio presets and an optional locked ratio. The video editor can crop the frames and choose a poster frame. Both use a focal point; a video's poster shares its root focal coordinates. Cropping produces new media bytes and the Payload record points to the resulting Sanity asset. After Save commits the change, the previous asset is removed when no Payload version, media row, or Sanity document still references it. A known URL can remain available temporarily through CDN caching.

Browser workflows prepare supported media without requiring Sharp. **Apply Changes** stages crop, focal point, and poster edits in the editor. **Save** persists them with the document and uploads any prepared file. Changing only a poster, focal point, or editorial field does not re-encode the video.

<!-- Screenshot placement: image crop and focal point; video crop and poster frame selection. -->

See the [crop and poster guide](./docs/media-admin.md#crop) and [asset lifecycle](./docs/asset-lifecycle.md#lifecycle).

## Asset Optimization

In full storage mode, new and replacement image and video uploads through the Payload Admin are prepared automatically in the browser.

| Asset                     | Default behavior                                                                 |
| ------------------------- | -------------------------------------------------------------------------------- |
| Image                     | Maximum 4096 px on the longest edge; quality set to 100% when resizing is needed |
| Video                     | Maximum 1920 × 1080 bounds, up to 60 FPS, H.264 in MP4 with Fast Start           |
| Audio                     | Uploaded bytes unchanged                                                         |
| Documents and other files | Uploaded bytes unchanged                                                         |

The image limit provides up to 2× pixels for a typical Full HD wide image container. Resized images are encoded with quality set to 100%; that setting does not make JPEG or WebP lossless. The video limit keeps a single downloadable MP4 within a common web resolution while limiting storage, transfer, and browser processing cost. Its bitrate target is selected from output resolution and frame rate, using 4 Mbps at Full HD/30 FPS and 6 Mbps at Full HD/60 FPS as reference points. This is bitrate selection for one MP4 file, not adaptive streaming. Audio is retained by default; required stereo audio conversion targets AAC at 192 kbps. Developers can opt to remove audio. Neither image quality nor a video bitrate target guarantees lossless output.

Compatible media keeps its submitted bytes when it already satisfies the policy. Processing does not upscale image dimensions or video frame rate or interpolate frames. Audio and documents are not automatically transformed. Image preparation determines the stored upload; the Sanity Image CDN separately generates responsive image variants on request.

Override selected values or disable preparation:

```ts
sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  optimization: {
    image: { maxLongEdge: 6000 },
    video: {
      maxLongEdge: 2560,
      maxShortEdge: 1440,
      maxFrameRate: 60,
    },
  },
})
```

```ts
sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  optimization: false,
})
```

See [optimization defaults, limits, and codec requirements](./docs/asset-optimization.md).

## Upload Transports

The internal transport is the default:

```text
Browser → Payload → Sanity
```

An optional Cloudflare Worker sends the file bytes directly from the browser to Sanity. Payload still authorizes the operation and finalizes the media document:

```text
Browser → Cloudflare Worker → Sanity
```

This can help when a Payload host limits request bodies. Vercel Functions currently document a 4.5 MB default request body limit. Their 20 MiB option is a public beta with runtime and configuration requirements. A Worker removes the main file body from that Payload Function request. The Worker has its own Cloudflare and configured transport ceilings, and poster/document requests may still pass through Payload. Cloudflare is optional. A custom endpoint can implement the package's signed HTTP upload protocol. [Vercel Function request limits](https://vercel.com/docs/functions/limitations#request-body-size) · [Cloudflare Worker request limits](https://developers.cloudflare.com/workers/platform/limits/)

Scaffold a Worker in the Payload application's directory with:

```sh
bunx payload-storage-sanity init cloudflare-worker
```

See the [transport overview and current provider limits](./docs/upload-transports.md) and [Cloudflare setup guide](./docs/cloudflare-upload-transport.md) for configuration, secrets, environments, CI, and Infisical.

Sanity's 100 MB Content Lake request body limit and five minute dataset asset upload operation limit are different constraints. The five minute limit measures the upload operation, not the video's duration. [Sanity Content Lake technical limits](https://www.sanity.io/docs/content-lake/technical-limits)

## Sharp-free Processing

| Layer            | Responsibility                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------ |
| Browser          | New image and video preparation, local video crop, poster generation, and image crop preview     |
| Payload          | Authorization, asset records, relationships, document persistence, and the saved-image crop path |
| Upload transport | File transfer                                                                                    |
| Sanity           | File storage, CDN delivery, and image transformations                                            |

This division lets the plugin prepare media without bundling or requiring the native Sharp module, which removes one native dependency from the plugin's upload path. Other Payload collections and host configured server side image operations can still require Sharp. The plugin's Sharp-free path does not guarantee that the host application is compatible with every runtime. [Processing architecture](./docs/architecture/sharp-free.md)

## Frontend Integration

The Next.js entry exports `SanityImage`, `SanityVideo`, `createSanityImage`, and scoped loader helpers. The framework independent `/consumers` entry exports `buildSanityImageUrl` and `buildSanityVideoUrl`. Both consumer entries export `Asset`, `ImageAsset`, `VideoAsset`, `AudioAsset`, and `FileAsset` types. There is no package supplied mixed media component.

```tsx
import {
  SanityImage,
  SanityVideo,
  type ImageAsset,
  type VideoAsset,
} from '@klnap/payload-storage-sanity/consumers/next'

export function ProductMedia({ image, video }: { image: ImageAsset; video: VideoAsset }) {
  return (
    <>
      <div style={{ position: 'relative', aspectRatio: '16 / 9' }}>
        <SanityImage asset={image} fill sizes='(max-width: 720px) 100vw, 50vw' />
      </div>
      <SanityVideo asset={video} controls playsInline preload='metadata' />
    </>
  )
}
```

`SanityImage` uses Next.js responsive image sizing with the Sanity CDN loader. In other frameworks, `buildSanityImageUrl()` returns a transformed image URL, while `buildSanityVideoUrl()` returns the validated file URL. Ordinary Content Lake video assets are files delivered at their stored bitrate. They do not provide adaptive streaming. Browser playback also depends on the viewer's codec support. [Frontend integration](./docs/consumers.md)

## Asset Lifecycle & Storage Usage

Payload owns media documents, editorial data, relationships, drafts, and version history. Sanity stores the file bytes. The deletion guard protects referenced Payload media records, including references in drafts and historical versions. After a successful Payload commit, the plugin deletes an unreferenced Sanity asset when no configured media row, media version, or Sanity document uses it. Shared, externally referenced, historical, and uncertain assets are retained. The retryable cleanup ledger requires PostgreSQL; see the lifecycle guide for recovery and database migration details. Restoring a Payload version restores its associated supported asset and poster data. Optional sync endpoints reconcile Payload records with Sanity events.

The **Sanity Usage** drawer reports project storage and bandwidth for users with the configured Payload access. [Ownership, access, and synchronization](./docs/asset-lifecycle.md) · [Storage Usage configuration](./docs/sanity-usage.md) · [Failure and recovery behavior](./docs/FAILURE_SEMANTICS.md)

## Documentation

- [Storage collection behavior](./docs/storage.md)
- [Configuration and public API](./docs/configuration.md)
- [Asset optimization](./docs/asset-optimization.md)
- [Media management](./docs/media-admin.md)
- [Asset population shape](./docs/media-population.md)
- [Upload transports](./docs/upload-transports.md)
- [Cloudflare Worker setup](./docs/cloudflare-upload-transport.md)
- [Sharp-free processing](./docs/architecture/sharp-free.md)
- [Asset lifecycle and security boundaries](./docs/asset-lifecycle.md)
- [References and deletion protection](./docs/references.md)
- [Failure semantics and cleanup recovery](./docs/FAILURE_SEMANTICS.md)
- [Storage Usage](./docs/sanity-usage.md)
- [Troubleshooting](./docs/TROUBLESHOOTING.md)
- [Upgrade guide](./docs/migrations/upgrade.md)
- [PostgreSQL asset field migration](./docs/migrations/postgres-upgrade.md)

## Examples

- [Payload sandbox](./examples/payload-sandbox) configures the plugin with PostgreSQL and a Sanity dataset.
- [Next.js consumer](./examples/next-consumer) demonstrates frontend usage. Run `bun run dev` from the package root after completing the sandbox setup.

## Compatibility & Limitations

The ranges below are declared in `package.json`; they are not a claim that every combination has been tested. CI checks selected consumer combinations.

| Dependency                                            | Declared range                          |
| ----------------------------------------------------- | --------------------------------------- |
| Payload, `@payloadcms/ui`, `@payloadcms/translations` | `>=3.94.1 <4`                           |
| React and React DOM                                   | `^19.3.1`                               |
| `@sanity/client`                                      | `>=6 <9`                                |
| Node.js                                               | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |
| Next.js consumer                                      | Optional peer, `>=16.4.5 <17`           |
| `next-video`                                          | Optional peer, `>=2.8.0 <3`             |
| `player.style` admin preview                          | Optional peer, `>=0.3.0 <1`             |

The package is ESM only. The optional Next.js consumer requires Next.js; the `next-video` preview also needs `player.style`. Browser processing requires supported WebCodecs and codecs. HEVC, HDR, Dolby Vision, wide color gamut, and unusual audio/video tracks are not universally processable. Selected consumer combinations are checked in CI. The Sharp-free consumer was exercised with Next.js 16.4.5, OpenNext Cloudflare 1.20.19, Wrangler 4.168.0, and Payload 3.94.1 in Node; that does not establish that a full Payload app runs in a Worker. See [media processing limits](./docs/asset-optimization.md) and [database requirements for deletion](./docs/asset-lifecycle.md#automatic-sanity-asset-cleanup).

Automatic optimization and browser editing run only in the Payload Admin workflow. REST and Local API uploads use the bytes supplied by the caller. Browser processing is not a server-side validation or security boundary. The internal and external transports have separate request and size constraints. Standard Sanity dataset asset URLs are publicly fetchable, and normal video file assets have no adaptive streaming. See [upload transport limits](./docs/upload-transports.md#limits) and [asset access](./docs/asset-lifecycle.md#access-and-cdn-delivery).

## License

[MIT](./LICENSE)
