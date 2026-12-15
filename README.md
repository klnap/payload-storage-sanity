# @klnap/payload-storage-sanity

[![npm version](https://img.shields.io/npm/v/@klnap/payload-storage-sanity)](https://www.npmjs.com/package/@klnap/payload-storage-sanity) [![CI](https://github.com/klnap/payload-storage-sanity/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/klnap/payload-storage-sanity/actions/workflows/ci.yml) [![MIT license](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

Manage and edit media in Payload CMS with Sanity storage and CDN delivery. Payload owns the media documents, permissions, relationships and editorial workflows. The plugin adds a gallery, image and video editors, automatic processing, asset cleanup and frontend components. Sanity Studio is optional.

**Maintenance status:** Feature development is complete. The API may change before 1.0. Pin an exact version and review changes before upgrading.

## Table of Contents

- [Features](#features)
- [Installation](#installation)
- [Quick start](#quick-start)
- [Media management](#media-management)
- [Image editing](#image-editing)
- [Video editing](#video-editing)
- [Media processing](#media-processing)
- [Upload transports](#upload-transports)
- [Configuration](#configuration)
- [Public API](#public-api)
- [Frontend integration](#frontend-integration)
- [Asset lifecycle and synchronization](#asset-lifecycle-and-synchronization)
- [Deployment and compatibility](#deployment-and-compatibility)
- [Troubleshooting](#troubleshooting)
- [Upgrading](#upgrading)
- [License](#license)

![Payload Media gallery with ten records, including photos, two videos, a PDF, audio and a spreadsheet](https://raw.githubusercontent.com/klnap/payload-storage-sanity/9d04ead89c92131f8c523581596f40556413d234/docs/assets/media-gallery.png)

## Features

- **Manage media in Payload Admin.** Search the gallery, preview files and reuse the same media record across documents.
- **Edit images and videos.** Crop the source, set a focal point and choose a poster frame. A video and its poster share one focal point.
- **Automate processing.** Optimize images and videos in the browser or on the server. Choose an engine per media type, independently of whether uploads go through Payload or a signed external endpoint.
- **Localize editorial text.** Give editors per-locale fields for alt text, captions, credits and custom text.
- **Protect shared assets.** Inspect references and prevent deletion of media in use. Cleanup checks drafts, retained versions and other references before removing unused Sanity assets.
- **Sync from Sanity.** Refresh existing media records through signed webhooks and reconcile missed changes in batches.
- **Deliver media.** Build CDN URLs in any framework or use Next.js components for responsive images, video playback and backgrounds.

## Installation

Use your Payload application’s package manager. In the examples below, prefix local commands such as `payload` and `payload-storage-sanity` with the runner in the last column.

| Manager | Install                                     | Local runner |
| ------- | ------------------------------------------- | ------------ |
| npm     | `npm install @klnap/payload-storage-sanity` | `npx`        |
| pnpm    | `pnpm add @klnap/payload-storage-sanity`    | `pnpm exec`  |
| Yarn    | `yarn add @klnap/payload-storage-sanity`    | `yarn run`   |
| Bun     | `bun add @klnap/payload-storage-sanity`     | `bunx`       |

The package installs the Sanity SDK, image URL builder, next-video and player.style. Keep your Payload packages on the same exact version. Check [host requirements](#deployment-and-compatibility) before installing on a pinned project.

## Quick start

Start with a Payload application and a Sanity project. Set `SANITY_PROJECT_ID`, `SANITY_DATASET` and `SANITY_API_TOKEN` on the server. The token needs read and write access to assets and folder documents. Grant delete access if you enable automatic cleanup.

If you already have an upload collection, keep its fields and access rules. Use its slug in `sanityStorage.collections` and skip the `Media` declaration below. Otherwise, add this collection to your existing `payload.config.ts`. Keep your database adapter, secret, other collections and plugins.

```ts
import { buildConfig, type CollectionConfig } from 'payload'
import { sanityStorage } from '@klnap/payload-storage-sanity'

const Media: CollectionConfig = {
  slug: 'media',
  upload: true,
  fields: [],
}

export default buildConfig({
  // Existing Payload configuration, including db and secret
  collections: [
    // Existing collections
    Media,
  ],
  plugins: [
    // Existing plugins
    sanityStorage({
      projectId: process.env.SANITY_PROJECT_ID!,
      dataset: process.env.SANITY_DATASET!,
      token: process.env.SANITY_API_TOKEN!,
      collections: {
        media: true,
      },
      deleteSanityAssets: false,
    }),
  ],
})
```

This example uses browser processing and internal uploads. **`deleteSanityAssets: false` keeps the files in Sanity when you replace or delete media in Payload.** It does not prevent deleting a Payload media document.

- **Payload access control** determines who can delete media documents through the collection’s `access.delete` rule.
- **`preventDeleteWhenReferenced`** defaults to `true` and blocks deletion when other documents or globals reference the media, even if the user has delete permission.
- **`deleteSanityAssets`** defaults to `true` and automatically removes unused files from Sanity. This requires PostgreSQL and a dedicated dataset where you control all writers. The example disables cleanup so you can start without PostgreSQL.

The plugin registers its Admin stylesheet automatically. Generate the Admin import map and Payload types with your [local runner](#installation).

```bash
payload generate:importmap
payload generate:types
```

If your adapter uses [database migrations](https://payloadcms.com/docs/database/migrations), run `payload migrate:create`, review the migration and apply it with `payload migrate` before deploying. Open **Media**, upload an image and save it. To edit stored files in the browser, allow the exact Admin origin in [Sanity CORS settings](https://www.sanity.io/manage).

> **Public delivery** — Anyone with a direct Sanity asset URL can read the file, even in a private dataset. Use a different delivery model for confidential files.

## Media management

Switch between **justified gallery**, **grid** and **list** views. Search by the collection’s configured fields, filter by media type and use Payload’s pagination, selection and bulk actions. Hover over a supported video to preview it. Use **Bulk Upload** where the collection allows it.

Open a media document to inspect its URL, file size, MIME type and available dimensions, aspect ratio or duration. Replace the file on the same document to keep existing relationships. The title field supplies the document heading unless the collection sets its own `admin.useAsTitle`.

### Upload fields

Use a Payload `upload` field with `relationTo: 'media'`. Editors can create a file, choose an existing record in the selection drawer or drop files onto the field. A single selection shows a preview with actions to open or remove it. With `hasMany: true`, drag thumbnails to reorder them or click the space around them to add more.

![Gallery upload field with five selected photos in their editorial order](https://raw.githubusercontent.com/klnap/payload-storage-sanity/9d04ead89c92131f8c523581596f40556413d234/docs/assets/media-field.png)

### Previews and localized text

Play supported audio directly in the document. PDFs open in the browser’s embedded viewer. Small text, Markdown, XML, JSON and CSV files can also be previewed, depending on the response headers and browser.

![Field Guide.pdf open in a Payload document with the embedded PDF viewer and page thumbnail](https://raw.githubusercontent.com/klnap/payload-storage-sanity/9d04ead89c92131f8c523581596f40556413d234/docs/assets/pdf-preview.png)

The plugin adds `alt` unless the collection already defines it. With Payload localization, editors enter text per locale, such as `alt.en` and `alt.pl`. Without localization, `alt` is a plain text field. Use [localized fields](#configuration) for captions, credits and other editorial text.

![English and Polish alt text for Alpine Reflections in the Asset tab](https://raw.githubusercontent.com/klnap/payload-storage-sanity/9d04ead89c92131f8c523581596f40556413d234/docs/assets/localized-fields.png)

### References

The **References** tab lists **Collection / Global**, **Document**, **Field** and **Status**. The first column pairs a Collection or Global badge with its label. Follow a document name to the record or global. Field labels replace raw paths when available. Search by title, label, field path or ID, and sort by any visible column. Status badges distinguish published, draft and historical references.

![References tab showing the published Frontend Playground global using this image in its Gallery field](https://raw.githubusercontent.com/klnap/payload-storage-sanity/9d04ead89c92131f8c523581596f40556413d234/docs/assets/media-references.png)

Editors see only records they can read. [Deletion protection](#asset-lifecycle-and-synchronization) checks all supported references, including those hidden from the current user.

## Image editing

Open the editor on a new upload or a stored image. Drag the crop edges, choose an aspect ratio preset or enter pixel dimensions. Lock proportions to resize the selection. Move the focal point to keep the subject visible when a layout uses `cover`.

![Alpine Reflections in the image editor with crop dimensions, aspect ratio presets, focal point coordinates and Apply Changes](https://raw.githubusercontent.com/klnap/payload-storage-sanity/9d04ead89c92131f8c523581596f40556413d234/docs/assets/image-editor.png)

A **crop** changes the saved pixels. A **focal point** stores positioning metadata and leaves the file intact. In both editors, **Apply Changes** stages the edit in the form. **Save** or **Publish** runs the selected processing steps and persists the result. A failed explicit crop blocks submission.

Automatic optimization can resize supported JPEG, PNG and WebP images. Transformations account for orientation and preserve supported transparency. Output size, color profiles and descriptive metadata can change. Keep originals separately if you need archival copies.

## Video editing

Play and seek through a supported video in the media document. Payload Admin uses next-video for interactive playback in both the detail view and editor.

![In Bloom video preview with playback controls in the Payload media document](https://raw.githubusercontent.com/klnap/payload-storage-sanity/9d04ead89c92131f8c523581596f40556413d234/docs/assets/video-player.png)

Crop the video using a preset or custom dimensions. Set the focal point, then scrub the **Poster Frame** timeline or enter a timestamp to select the still image.

![In Bloom with an active crop, focal point, playback controls and a poster frame selected at one second](https://raw.githubusercontent.com/klnap/payload-storage-sanity/9d04ead89c92131f8c523581596f40556413d234/docs/assets/video-editor.png)

The plugin can generate a poster automatically when it can decode a frame. A poster is a Sanity image attached to the video document. The poster and video share a focal point. Replacing only the poster, moving the focal point or changing editorial text preserves the video bytes.

## Media processing

- `processing` determines where transformations run. Images and videos default to the browser.
- `optimization` selects automatic transformations. Automatic optimization requires full mode and defaults to enabled for both media types.
- `upload.transport` determines how bytes reach Sanity. By default they pass through Payload.

Choose `'browser'` or `'server'` for both media types, or set `processing: { image: 'server', video: 'browser' }`. Each type takes precedence over `processing.default`, which falls back to `'browser'`. Poster processing follows video. Server processing requires full mode, PostgreSQL and the [server entrypoint](#native-processing).

| Engine  | Images                        | Video and posters        |
| ------- | ----------------------------- | ------------------------ |
| Browser | Canvas and browser image APIs | Mediabunny and WebCodecs |
| Server  | Sharp                         | FFmpeg and ffprobe       |

Automatic preparation applies to Admin submissions. REST and Local API callers supply their own bytes. Set `optimization: false` to disable automatic preparation, or disable only `optimization.image` or `optimization.video`. Explicit edits remain available.

### Optimization defaults

- **Image** — `maxLongEdge: 3840` pixels. Use a positive integer for the edge limit. Optional `quality` is an integer from 1 to 100 for JPEG and WebP. Omit it for Canvas quality 0.92 or the server encoder’s default.
- **Video** — `maxLongEdge: 1920`, `maxShortEdge: 1080`, `maxFrameRate: 60` and `removeAudio: false`. Both edge limits must be integers of at least 2 and the frame rate must be positive. The encoder chooses a bitrate for the output unless you supply `bitrate` as a positive integer in bits per second. A high source bitrate alone does not trigger a default encode.

The processor can keep a compliant file, remux compatible tracks or encode H.264 in MP4 with AAC audio where applicable. Optional optimization may retain a valid original within the upload limits. A requested crop or `removeAudio: true` must succeed and pass validation. Neither engine guarantees a target file size or produces adaptive streams.

<details>
<summary>Processing limits and format support</summary>

These limits apply to transformations. A file that needs no processing can still be uploaded if it meets the collection, transport and host limits.

| Engine        | Maximum input | Maximum output    | Processing limits                                                                                                                   |
| ------------- | ------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Browser image | 50 MiB        | 100,000,000 bytes | 64 million source pixels. Header inspection starts with up to 2 MiB and can read the full JPEG.                                     |
| Server image  | 32 MiB        | 32 MiB            | 60 million source pixels for JPEG, 25 million for PNG or WebP. Sharp transformations have a 25-second timeout per step.             |
| Browser video | 1 GiB         | 100,000,000 bytes | 30 minutes. Cropping and transcoding are limited to 9 million pixels per frame. Optimization analyzes up to 500,000 video packets.  |
| Server video  | 100 MiB       | 100 MiB           | 120 seconds, 9 million pixels per frame and 12 streams. Video processing checks for at most 240 fps and an estimated 14,400 frames. |

- **Images.** Use single-frame JPEG, PNG or WebP. Animated images, HEIC, RAW and ProRAW are outside the transformation pipeline.
- **Video.** Both engines inspect MP4, MOV, WebM and Matroska. Browser transcoding needs a Web Worker, a compatible decoder and a WebCodecs H.264 encoder. Server decoding depends on the installed FFmpeg build. Re-encoding produces H.264 in MP4 with AAC for retained audio. Use a single video track. Encoded dimensions are rounded down to even pixels, with a minimum of 2 × 2. HDR, transparency, subtitles or extra tracks can prevent an edit. A crop can omit linked timecode. Playback and seeking still depend on the browser.
- **Frames and posters.** The browser counts packets during frame-rate analysis. The server multiplies duration by the average frame rate, falling back to the reported rate or 240 fps. Poster extraction skips that estimate. Server posters fit within 1280 × 1280 pixels. Browser poster drafts accept up to 10 MiB before compression. Prepared JPEG posters are limited to 384 KiB.
- **Resources.** Server image and video jobs share two processing slots per process and a 90-second processing deadline per job. Allow writable temporary storage. Browser memory, Canvas dimensions, upload limits, proxy request sizes and host timeouts can lower the effective limits. Editing stored video in the browser requires byte-range support (`206 Partial Content`).

</details>

## Upload transports

Internal uploads need no extra service. Choose an external transport when the Payload host cannot accept large request bodies.

| Processing | Internal                                                          | External                                                                                        |
| ---------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Browser    | Browser prepares the file and sends it through Payload to Sanity. | Browser sends prepared bytes to the signed endpoint, which uploads to Sanity.                   |
| Server     | Payload receives the source, prepares it and uploads the result.  | The endpoint stages the source in Sanity. Payload reads it, prepares it and uploads the result. |

External uploads require full mode, PostgreSQL, a managed collection and a valid Payload `serverURL`. Use an HTTPS origin in production. Payload authorizes each operation, issues a signed ticket and verifies the receipt before saving. Keep the signing secret and Sanity tokens off the client. If a transfer ends ambiguously, check its outcome before retrying or switching transports.

### Cloudflare Worker

Run the initializer from the Payload application root with your [local runner](#installation).

```bash
payload-storage-sanity init cloudflare-worker
```

The default directory is `workers/payload-sanity-storage`. Use `--dir` or `--name` to customize it and `--no-local-secrets` to manage secrets yourself. Configure `SANITY_API_TOKEN` on the Worker and the same random `SANITY_UPLOAD_SECRET` of at least 32 UTF-8 bytes on both servers. Payload and the Worker may use different Sanity tokens. Set `SANITY_UPLOAD_WORKER_URL` on Payload to the deployed Worker origin.

Follow the generated README to install dependencies in the Worker directory or your workspace. Use the local `wrangler login` command, prepare `.env.deploy` and run the `deploy` script. For CI, pass `--secrets-from-env` to the script to read both secrets from the environment.

The Worker uses `@klnap/payload-storage-sanity/cloudflare`. Optional bindings are `SANITY_API_VERSION` and `ALLOW_LOCAL_HTTP` for loopback development. The CLI also supports `deploy cloudflare` with `--env` and either `--secrets-file` or `--secrets-from-env`.

<details>
<summary>Custom upload services and protocol versions</summary>

A custom `UploadTransport` must provide an HTTPS `endpoint` without credentials, query or fragment, a positive integer `maxSizeBytes`, a private `secret` of at least 32 UTF-8 bytes and `protocolVersion` of `1` or `2`. HTTP is for local loopback development only.

Implement the ticket, claim and receipt flow with the signing and verification helpers from `@klnap/payload-storage-sanity/upload-protocol`. Payload issues tickets at `/api/sanity-storage/upload/tickets` and records claims at `/api/sanity-storage/upload/claim`. Tickets last five minutes. Preserve expiry, replay protection, size limits and operation binding.

Version 1 handles ordinary transfers. Version 2 also binds poster transfers to the owner, source and operation. `cloudflareTransport` selects version 2 at `/sanity-storage/upload`. Its default limit is 50 MiB, its maximum is 100,000,000 bytes and posters are capped at 10 MiB.

</details>

## Configuration

This example uses PostgreSQL, a dedicated dataset and a localized `media` collection. A Worker receives uploads, Sharp processes images on the server and the browser prepares video. Configure the Worker and [native dependencies](#native-processing) first. Use separate secrets for uploads and webhooks.

Use this configuration in place of the Quick Start plugin in `payload.config.ts`. Keep your existing locales. `localizedFields` requires at least one locale object with a `code`. The plugin ignores string-only entries.

```ts
import { buildConfig } from 'payload'
import { sanityStorage } from '@klnap/payload-storage-sanity/server'
import { cloudflareTransport } from '@klnap/payload-storage-sanity/cloudflare-transport'

export default buildConfig({
  // Existing Payload configuration, including the media upload collection
  serverURL: process.env.PAYLOAD_SERVER_URL!,
  localization: {
    defaultLocale: 'en',
    locales: [
      { code: 'en', label: 'English' },
      { code: 'pl', label: 'Polish' },
    ],
  },
  plugins: [
    // Existing plugins
    sanityStorage({
      projectId: process.env.SANITY_PROJECT_ID!,
      dataset: process.env.SANITY_DATASET!,
      token: process.env.SANITY_API_TOKEN!,
      apiVersion: '2026-01-01',
      mode: 'full',

      collections: {
        media: {
          alt: { required: true },
          localizedFields: [
            { name: 'caption', label: 'Caption' },
            { name: 'credit', label: 'Credit' },
            { name: 'sourceNote', label: 'Source note' },
          ],
          folder: { image: 'Editorial/Photos' },
        },
      },
      admin: {
        gallery: true,
        titleInput: true,
        uploadBusyShield: true,
        previewSize: 'medium',
        usage: false,
      },

      processing: { image: 'server', video: 'browser' },
      optimization: {
        image: { maxLongEdge: 2560, quality: 85 },
        video: { maxLongEdge: 1920, maxShortEdge: 1080, maxFrameRate: 30 },
      },
      uploadMaxSize: {
        default: 10 * 1024 * 1024,
        byType: { image: 20 * 1024 * 1024, video: 50 * 1024 * 1024 },
      },
      upload: {
        transport: cloudflareTransport({
          workerUrl: process.env.SANITY_UPLOAD_WORKER_URL!,
          secret: process.env.SANITY_UPLOAD_SECRET!,
          maxSizeBytes: 50 * 1024 * 1024,
        }),
      },

      folders: { video: 'Editorial/Clips', poster: 'Editorial/Posters' },
      populate: { preset: 'default', includeImageDetails: false, localPopulate: true },
      dedupeUploads: true,
      preventDeleteWhenReferenced: true,
      deleteSanityAssets: true,
      sync: {
        enabled: true,
        webhook: {
          secret: process.env.SANITY_WEBHOOK_SECRET!,
          collection: 'media',
          maxBodySizeBytes: 262144,
        },
        reconcile: { collection: 'media' },
        onDeleted: 'mark',
      },
    }),
  ],
})
```

### Storage and collections

| Option                          | Default and purpose                                                                                                                                                                                                                                   |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projectId`, `dataset`, `token` | Supply the project and dataset. Full storage and enabled sync also require a private token.                                                                                                                                                           |
| `apiVersion`, `resolveFetch`    | Sanity API `2026-01-01` and the SDK’s fetch implementation. Override the resolver for a custom fetch environment.                                                                                                                                     |
| `cdnBaseUrl`                    | Sanity’s CDN. Override for a compatible delivery origin.                                                                                                                                                                                              |
| `mode`                          | `'full'` (default) installs the adapter. `'fields-only'` registers cloud storage fields without the adapter. `'off'` skips cloud storage registration. Collection hooks and endpoints can still run.                                                  |
| `collections`                   | Omit to discover eligible upload collections without an adapter. An explicit map selects only listed collections. An empty map selects none.                                                                                                          |
| `uploadMaxSize`                 | No plugin limit by default. Supply bytes or `default` and `byType` for `image`, `video`, `audio` and `file`. Collection settings override matching keys. The type limit wins over the default. Lower infrastructure and processor limits still apply. |

Each listed slug must exist. Use `true` or `{}` to enable the defaults, or `false` or `{ enabled: false }` to exclude a collection entirely. Enabled collections must support uploads. Full mode refuses to replace an existing adapter.

<details>
<summary>Collection fields, access and population</summary>

- `alt.enabled` defaults to `true`. Set `alt.required` to require a value in every locale or in the single field on a non-localized site. It defaults to `false`.
- `localizedFields` defaults to `[]`. Give each field a unique `name` and a `label`. Each stores one string per Payload locale. Set `required: true` to require all translations. Use names that do not conflict with existing fields.
- `disableLocalStorage` and `disablePayloadAccessControl` default to `true`. The latter affects adapter delivery checks only. Payload document permissions remain in effect. The cloud storage `prefix` is unset by default.
- `populate` controls how much related media Payload returns. The `'default'` preset selects common frontend fields, including `alt`, `caption` and `credit`. Use an explicit selection for other editorial fields. Set `includeImageDetails: true` to add palette, BlurHash and ThumbHash. The `'full'` preset retains the full document.
- `localPopulate` applies the projection to Local API reads as well as nested REST results. It defaults to `true` for `'default'` and `false` for `'full'`. Collection options override individual keys. Direct document reads and authenticated requests keep the media document shape.

For a single Payload query, use `populate: { media: fullPopulate() }` or customize the selection with `fullPopulate({ extend, exclude })`. Use `createPopulate({ extend, exclude })` to create a reusable selector. Both helpers are available from the package root.

</details>

<details>
<summary>Admin preferences and project usage</summary>

The `admin` switches `gallery`, `titleInput` and `uploadBusyShield` default to `true`. They enable the media list, add a title field when missing and block interaction during saves. Each collection can override these switches. An existing custom list view takes precedence.

`admin.previewSize` controls upload field previews. Choose `'small'` (150 × 150, default), `'medium'` (320 × 320), `'large'` (1600 × 1000 with a tall cover) or positive integer `{ width, height }` in pixels. An individual upload field can set `custom.sanityStorage.previewSize`.

`admin.usage` defaults to `true`. With an authorized Sanity token, `GET /api/sanity-storage/usage` reports usage for the **whole project**. The plugin adds no usage widget to the dashboard or media toolbar. For a custom list action, render `SanityUsageAction` from `@klnap/payload-storage-sanity/admin` with the project ID, access callback and Payload list context. Set `usage: false` to disable the endpoint.

By default, the user must be signed in, have Admin access and have unconditional read access to at least one managed collection. A row filter is insufficient. Supply `usage.access({ req })` returning a boolean or promise to replace the authorization rule for signed-in users. No plan or quotas are assumed. Specify `plan` (`'free'` or `'growth'`) or override `quotas.assets` and `quotas.bandwidth` with `{ bytes, behavior? }`. Behavior can be `'hard-limit'` or `'billable-overage'`.

</details>

## Public API

<details>
<summary>Package entrypoints and runtime requirements</summary>

Append each path to `@klnap/payload-storage-sanity`. Use the package name alone for the root import.

| Path                     | Principal exports and purpose                                                                                                                      | Runtime                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Root                     | `sanityStorage` registers the plugin. `fullPopulate` and `createPopulate` select relationship fields. Also exports the `Asset` type.               | Payload server with browser processing                        |
| `/server`                | Same plugin and population helpers with native processing support                                                                                  | Node.js with Sharp for images or FFmpeg and ffprobe for video |
| `/admin`                 | Payload components including `GalleryList`, `AssetUpload`, `UploadFieldPreview`, `LocalizedMediaFields`, `MediaReferences` and `SanityUsageAction` | Payload Admin and its import map                              |
| `/client`                | `createSanityClient` and `SANITY_IMAGE_METADATA_EXTRACT` for Sanity requests                                                                       | Server for authenticated requests                             |
| `/folders`               | `assignSanityAssetFolder` creates a folder hierarchy and assigns an asset                                                                          | Server with a writable Sanity client                          |
| `/upload-protocol`       | `signSanityUploadTicket`, `verifySanityUploadTicket`, `signSanityUploadReceipt`, `verifySanityUploadReceipt` and `verifySanityClientUploadContext` | Trusted server or Worker with Web Crypto                      |
| `/cloudflare-transport`  | `cloudflareTransport` configures the signed upload endpoint                                                                                        | Payload server                                                |
| `/cloudflare`            | Default Worker with a `fetch` handler, or `handleCloudflareUpload` for an existing Worker                                                          | Cloudflare Workers                                            |
| `/consumers`             | `Asset`, `buildSanityImageUrl` and `buildSanityVideoUrl`                                                                                           | Browser or server, independent of Payload and Next.js         |
| `/consumers/next`        | `SanityImage`, `SanityVideo`, `SanityImageOrVideo`, `createSanityImage` and image loaders                                                          | Next.js and React                                             |
| `/consumers/next/loader` | Default image loader for Next.js                                                                                                                   | Next.js                                                       |
| `/styles/admin.css`      | Admin stylesheet registered automatically by the plugin                                                                                            | CSS import in the Admin build                                 |

</details>

## Frontend integration

Use populated media objects in your application. A relationship ID alone has no URL, dimensions, focal point or poster.

![The same photo and video rendered inline and as backgrounds with text overlays in the Next.js playground](https://raw.githubusercontent.com/klnap/payload-storage-sanity/9d04ead89c92131f8c523581596f40556413d234/docs/assets/frontend.png)

### Load a localized image from Payload

Suppose an existing `articles` collection has an upload field `{ name: 'heroMedia', type: 'upload', relationTo: 'media' }`. This Next.js Server Component uses the English and Polish locales and `caption` field from [Configuration](#configuration). This example assumes the article and its image are publicly readable. Adjust the generated types import to your project.

```tsx
import config from '@payload-config'
import { getPayload } from 'payload'
import { SanityImage } from '@klnap/payload-storage-sanity/consumers/next'
import type { Article } from '@/payload-types'

export async function ArticleHero({ id, locale }: { id: Article['id']; locale: 'en' | 'pl' }) {
  const payload = await getPayload({ config })
  const article = await payload.findByID({
    collection: 'articles',
    id,
    depth: 1,
    locale,
    overrideAccess: false,
    disableErrors: true,
  })

  const image = article?.heroMedia
  if (!image || typeof image !== 'object' || !image.mimeType?.startsWith('image/')) return null

  return (
    <figure>
      <SanityImage asset={image} sizes='(max-width: 800px) 100vw, 800px' />
      {typeof image.caption === 'string' && <figcaption>{image.caption}</figcaption>}
    </figure>
  )
}
```

`depth: 1` requests the related media. The guard handles a missing article, an empty field or an unresolved ID. Generated Payload types describe the stored locale groups. For public reads with the default population settings, the plugin resolves `alt`, `caption` and `credit` to strings or `null` for the requested locale. `SanityImage` uses that alt text automatically, preserves an explicit empty string and never substitutes another language.

### URLs in any framework

The `/consumers` entrypoint works without a Payload runtime. Both helpers return a URL or `null`.

```ts
import {
  buildSanityImageUrl,
  buildSanityVideoUrl,
  type Asset,
} from '@klnap/payload-storage-sanity/consumers'

export function mediaUrls(image: Asset, video: Asset) {
  return {
    thumbnail: buildSanityImageUrl(image, { width: 640, fit: 'max', quality: 80 }),
    playback: buildSanityVideoUrl(video),
  }
}
```

Image URLs support `width`, `height`, `fit`, `quality` and a pixel `rect`. Automatic format selection is on by default. For an asset reference without a stored URL, pass a Sanity `client` with a compatible `config()` method. Use `cdnBaseUrl` for a custom delivery origin. See [Sanity image transformations](https://www.sanity.io/docs/apis-and-sdks/image-urls).

### Next.js images and video

```tsx
import { SanityImage, SanityVideo, type Asset } from '@klnap/payload-storage-sanity/consumers/next'

export function Story({ photo, clip }: { photo: Asset; clip: Asset }) {
  const sizes = '(max-width: 800px) 100vw, 800px'
  return (
    <article style={{ maxWidth: 800 }}>
      <SanityImage asset={photo} sizes={sizes} style={{ width: '100%', height: 'auto' }} />
      <SanityVideo asset={clip} poster={{ sizes }} />
    </article>
  )
}
```

`SanityImage` uses [Next.js Image](https://nextjs.org/docs/app/api-reference/components/image) with a Sanity loader. Set `sizes` to match the rendered width so the browser can choose an appropriate source. Pass dimensions or supply them on the asset. Without dimensions the component uses `fill`, which requires a positioned parent with a defined size.

- **Alt text** resolves from the explicit `alt`, asset text, `fallbackAlt` and finally an empty string. Use `alt=""` for decorative images.
- **Positioning** uses the saved focal point for cover layouts, centered by default. Use `disableFocal` to opt out.
- **Placeholders** use Sanity’s low-quality image preview (LQIP). Set `placeholderFallback={false}` to skip the neutral blur when LQIP is missing, or `disablePlaceholder` to skip both. Use `fallback` for missing or failed images.

`SanityVideo` uses [next-video](https://next-video.dev/docs) with controls, inline playback, `preload="none"` and the Sutro theme by default. The example screenshot uses Instaplay. Pass a player `theme` to customize the controls. Autoplay, mute, looping and fill are off by default. The player contains the full frame unless you use `fill` or `objectFit="cover"`.

A child with `slot="poster"` takes precedence over an explicit poster URL or static image. Otherwise, the component renders the saved poster with responsive image options such as `sizes`. Without a usable video source it renders nothing.

### Backgrounds and mixed media

Use `SanityImageOrVideo` for a field that accepts either type. It chooses by MIME type and loads the video component on demand. The same layout can place content over a still or a moving background.

```tsx
import { SanityImageOrVideo, type Asset } from '@klnap/payload-storage-sanity/consumers/next'

export function Cover({ asset, title }: { asset: Asset; title: string }) {
  return (
    <header style={{ position: 'relative', aspectRatio: '16 / 9' }}>
      <SanityImageOrVideo
        asset={asset}
        fill
        sizes='100vw'
        image={{ alt: '' }}
        video={{ mode: 'background', autoPlay: true, muted: true, loop: true }}
      />
      <h1 style={{ position: 'relative', color: 'white', background: '#0009' }}>{title}</h1>
    </header>
  )
}
```

Shared `sizes` and `quality` apply to images and managed video posters. Pass `image` and `video` for branch-specific props and `fallback` for unsupported media. Background mode uses `next-video/background-player` without controls or a theme. Cover positioning follows the focal point. Account for autoplay restrictions and offer a still image for users who prefer reduced motion.

<details>
<summary>Custom data shapes and loaders</summary>

Pass `assetMapping` with dot paths such as `{ url: 'photo.url', alt: 'description' }` to map your own image fields, or use `createSanityImage<T>({ assetMapping, fallback })` to share the mapping. The Next.js entrypoint also exports `sanityImageLoader` and `createSanityImageLoader`. The default export from `@klnap/payload-storage-sanity/consumers/next/loader` is a standalone loader. Only compatible image paths receive transformations.

For server-side integrations, `/client` exports `createSanityClient` and `SANITY_IMAGE_METADATA_EXTRACT`. Keep authenticated clients on the server.

</details>

## Asset lifecycle and synchronization

Payload relationships point to a media document. Its `sanity.asset._id` identifies an image or file in a particular Sanity project and dataset. A video’s `poster.sanity.asset` and `poster.timestamp` belong to that same Payload document. Multiple documents can share a Sanity asset.

- **Folders** group new assets for `sanity-plugin-media`. The built-in paths are `Payload/images`, `Payload/videos`, `Payload/audio` and `Payload/files`. Posters go under `_posters` in the video folder. Override individual categories in `folders` or use `false` to disable all assignment. A collection’s `folder` accepts a single path, category overrides or `false`. Changing paths leaves existing assets in place. For manual assignment, `/folders` exports `assignSanityAssetFolder`.
- **Duplicate uploads** are allowed by default. In full mode, `dedupeUploads: true` checks the file’s SHA-1 on create and reports a conflict for a duplicate. This check is separate from Sanity sharing identical file content.
- **Document deletion** is blocked by default when supported references exist. Override `preventDeleteWhenReferenced` globally or per collection. A draft or retained version can still depend on an older file.
- **Remote cleanup** defaults to `deleteSanityAssets: true`. After a successful commit, the plugin checks replaced or removed files and posters against current documents, drafts, versions and active upload sessions. Shared or uncertain assets are retained. External URLs and weak Sanity references cannot reliably protect a file. Disable cleanup if other writers use the dataset independently.

### Sync from Sanity

`sync.enabled` defaults to `false`. Turn it on with a server token and `webhook.secret` to refresh existing Payload records when their Sanity assets change. Each route targets its configured `collection` or the first managed collection. Paths below assume Payload’s default `/api` base.

- **Webhook** — `POST /api/sanity-storage/sync/webhook` applies signed change events to matching media.
- **Batch reconciliation** — `POST /api/sanity-storage/sync/reconcile` checks records against Sanity after missed events. Enabled with sync unless `reconcile: false`.
- **Cleanup** — `POST /api/sanity-storage/assets/reconcile` retries eligible remote deletions when automatic cleanup is configured. It works independently of inbound sync.

`onDeleted: 'mark'` keeps the Payload document available for recovery if the upstream asset disappears. Use `'delete'` only if confirmed upstream deletions should also remove eligible documents. This policy is incompatible with external uploads.

<details>
<summary>Webhook format, permissions and reconciliation</summary>

In [Sanity Manage](https://www.sanity.io/manage), open **API → Webhooks** and create a [GROQ-powered webhook](https://www.sanity.io/docs/content-lake/webhooks) for the configured dataset. Select **Create**, **Update** and **Delete**. Use **POST** with the public HTTPS URL of the webhook route and set **Secret** to the same value as `sync.webhook.secret`.

**Filter**

```groq
coalesce(after()._type, before()._type) in ["sanity.imageAsset", "sanity.fileAsset"]
```

**Projection**

```groq
{
  "projectId": sanity::projectId(),
  "dataset": sanity::dataset(),
  "ids": {
    "created": select(delta::operation() == "create" => [after()._id], []),
    "updated": select(delta::operation() == "update" => [after()._id], []),
    "deleted": select(delta::operation() == "delete" => [before()._id], [])
  }
}
```

Sanity sends `sanity-webhook-signature: t=<unix-milliseconds>,v1=<base64url>`. The plugin verifies the HMAC-SHA256 signature over the timestamp, a period and the exact request bytes. It rejects timestamps more than five minutes past or future. Repeated deliveries within that window can be processed again. The default `maxBodySizeBytes` is 262144 (256 KiB). Larger requests return 413.

Batch reconciliation defaults to authenticated, non-service users from the Admin auth collection. Override the caller policy with `sync.access({ req })`. Media access checks still apply, including update permission for a dry run.

Start with `{ "dryRun": true, "page": 1, "limit": 500, "maxRows": 1000 }`. These are the default page and batch sizes. Omit `dryRun` to apply changes. Keep `maxRows` at least as large as `limit` and at most 5000. If `truncated` is true, pass `nextPage` as the next `page`.

</details>

<details>
<summary>Retrying cleanup and handling unknown deletion outcomes</summary>

The cleanup route uses `sync.access` or the default Admin policy. It processes up to 100 eligible rows per request. Schedule retries in your application if needed.

If Sanity may have received a deletion but the outcome is unknown, the plugin blocks reuse of that asset identity. A timeout or a later read cannot resolve it. Keep the block unless Sanity history confirms the exact transaction deleted the exact asset in the recorded project and dataset. After confirmation, stop all writers and cleanup jobs, back up the row and verify its unresolved state and identifiers again. Only then remove that specific cleanup row through the privileged Payload Local API.

</details>

## Deployment and compatibility

| Host                                                            | Supported versions                           |
| --------------------------------------------------------------- | -------------------------------------------- |
| Node.js                                                         | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`      |
| `payload`, `@payloadcms/ui`, `@payloadcms/plugin-cloud-storage` | `>=3.94.1 <4`, all at the same exact version |
| `react` and `react-dom`                                         | `^19.3.1`                                    |
| Next.js                                                         | `>=16.4.5 <17`, optional direct peer         |
| Sharp                                                           | `^0.35.5`, optional peer for server images   |

Although this package marks Next.js as optional, both `@payloadcms/ui` and `next-video` require it as a peer. Use the supported Next.js range above in the host application. The framework-independent `/consumers` entrypoint runs without importing Next.js.

Align the database adapter and other Payload packages with the host version. If npm selects a newer cloud storage plugin for an older pinned Payload host within the supported range, add this override to the application’s root `package.json` and reinstall.

```json
{
  "overrides": {
    "@payloadcms/plugin-cloud-storage": "$payload"
  }
}
```

**Database.** Use Payload’s PostgreSQL adapter for automatic cleanup, server processing or external uploads. Include `sanity-storage-asset-cleanup` for cleanup and `sanity-upload-sessions` for server processing or external transfers in your generated migrations. With another adapter, use internal browser uploads and `deleteSanityAssets: false`.

**Browser and CDN.** Allow the exact Admin origin to read stored files. Video seeking may require byte ranges. Check codec support on your target devices. Validate uploads on the server even when the browser prepares them. A crop cannot guarantee secure redaction of earlier versions or copies.

### Native processing

Import `sanityStorage` from `@klnap/payload-storage-sanity/server` in a Node.js process. Browser-only applications can use the root import and skip native dependencies.

- **Images** — Install `sharp@0.35.5` for the deployment platform using `npm install --save-exact` or the `add --exact` command in pnpm, Yarn or Bun. Remove Payload image transforms such as `imageSizes`, `resizeOptions` and `formatOptions` from managed collections before enabling server image processing.
- **Video and posters** — Install matching FFmpeg and ffprobe binaries in one trusted directory. FFmpeg 8 or later is recommended. Check for seekable `fd` support, `libx264`, AAC, MJPEG and the scale filter’s `reset_sar` option. Video alone needs no Sharp. On POSIX, discovery checks `/usr/bin` and trusted absolute `PATH` directories. Set `PAYLOAD_SANITY_FFMPEG_DIR` to an administrator-controlled absolute directory to override discovery. Windows requires this setting.

For serverless deployments, package the executables and shared libraries, allow writable temporary storage and check memory, request size and execution time. External uploads bypass the Payload request body limit for file bytes. Server processing still needs time to download, transform and upload them. Processing sessions protect assets for five minutes. Reconcile cleanup after that window and plan housekeeping for abandoned transfers.

## Troubleshooting

<details>
<summary>Common setup, upload and delivery problems</summary>

- **Sanity returns 401 or 403.** Check the project and dataset, then verify the server token can read and write assets and folder documents. For external uploads, check the Worker token separately.
- **Stored files display but editing fails.** Add the exact Admin origin, including scheme and port, to [Sanity CORS settings](https://www.sanity.io/manage). Check that your CDN or proxy permits cross-origin reads and video range requests.
- **Payload reports incompatible dependencies.** Align Payload, its UI, database adapter and cloud storage plugin to one exact version. Check the [host requirements](#deployment-and-compatibility) and reinstall.
- **Admin components or database columns are missing.** Regenerate the import map and types. Review and apply pending migrations in the target environment using the [quick start](#quick-start) commands.
- **A file uploads but cannot be edited or played.** Check the [processing limits](#media-processing) and test the actual codecs in the target browser. For broad video compatibility, use H.264 and AAC in MP4.
- **Uploads return 413 or time out.** Compare `uploadMaxSize` and the transport limit with the host’s request, memory and execution limits. External uploads bypass the Payload request size limit for file bytes. Server processing still needs time and temporary storage.
- **Server processing fails to start.** Use the [server entrypoint](#native-processing). Install Sharp for the deployment platform or check that matching FFmpeg and ffprobe binaries are executable in the same trusted directory.
- **External uploads fail before saving.** Check Payload’s `serverURL`, the deployed Worker origin and the matching `SANITY_UPLOAD_SECRET`. Verify the Worker can reach the Payload claim endpoint.
- **Sanity changes do not appear.** Check delivery attempts, the dataset, triggers and [webhook projection](#sync-from-sanity). For 401 responses, verify the shared secret, server clock and that proxies preserve the signature header and raw body. Run reconciliation to recover missed updates.

</details>

## Upgrading

For **0.6.x → 0.7.0**, remove `admin.videoPlayer` from both plugin and collection options. Replace imports from `@klnap/payload-storage-sanity/admin/video` and uses of `AssetUploadNextVideo` with `AssetUpload` from `@klnap/payload-storage-sanity/admin`. Remove the `VideoPlayer` prop. The package now installs the Sanity client and player dependencies directly.

If you use sync, configure the [native Sanity webhook](#sync-from-sanity). Custom senders using seconds and hexadecimal signatures must switch to milliseconds and unpadded base64url.

Regenerate the import map and types using the [quick start](#quick-start) commands. The player change alone needs no database migration. If upgrading from before 0.6 with external uploads, migrate the upload session schema even if you keep browser processing. It adds the `processing` kind and indexes for `assetId`, `processingSourceAssetId` and `processingPosterAssetId`.

See the [changelog](./CHANGELOG.md) for release history and the [security policy](./SECURITY.md) for vulnerability reporting and security decisions.

## License

[MIT](./LICENSE). The screenshots use [Unsplash photography](https://unsplash.com/license), [MDN’s CC0 flower video](https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4) and [Samplelib video](https://samplelib.com/sample-mp4.html).
