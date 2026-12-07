# @klnap/payload-storage-sanity

Sanity asset storage, enhanced media management, and frontend media components for Payload CMS.

Store images, videos, audio, and files in Sanity Content Lake while managing media directly in Payload Admin. Deliver assets through Sanity's CDN and render them using native frontend components.

Payload owns media records, editorial metadata, access control, relationships, drafts, and versions. Sanity owns the underlying asset files and CDN delivery.

No Sanity Studio installation is required.

> **Pre-1.0 software**
>
> This package is under active development. Its API and data model may change before version 1.0.0 without backward compatibility. Pin an exact version in production and review the [changelog](./CHANGELOG.md) before upgrading.

![Payload media gallery with image, video, audio and file records](./docs/assets/media-gallery.png)

## Features

### Storage

- Native Sanity image and file assets.
- Automatic discovery of eligible Payload upload collections.
- Collection-specific storage and metadata configuration.
- Configurable folders, upload limits, and duplicate detection.
- Native asset snapshots and Sanity CDN delivery.
- Optional Cloudflare Worker and custom upload transports.

### Media management

- Justified, grid, and native list layouts.
- Media filtering, selection, and bulk actions.
- Image, video, audio, and supported document previews.
- Physical image and video cropping.
- Focal point and video poster editing.
- Browser-side image optimization and video preparation.
- Localized editorial metadata.
- Upload relationship previews.
- Reference inspection and Sanity usage information.

### Asset lifecycle

- Reference-aware Payload media deletion.
- Automatic cleanup of replaced and deleted Sanity assets.
- Draft and historical version protection.
- Native Payload version restoration.
- PostgreSQL-coordinated post-commit cleanup.
- Durable deletion outbox and reconciliation.
- Optional synchronization with Sanity asset events.

### Frontend

- Responsive `SanityImage` using Next.js Image and Sanity CDN transformations.
- `SanityVideo` using native next-video player and background components.
- `SanityImageOrVideo` for mixed image and video relationships.
- Responsive posters, focal positioning, and image placeholders.
- Framework-neutral asset types and URL utilities.
- Reusable Next.js image loaders.

## Installation

```bash
bun add --exact @klnap/payload-storage-sanity
# or
npm install --save-exact @klnap/payload-storage-sanity
```

The storage integration requires Payload, its Admin dependencies, React, and `@sanity/client`.

Automatic remote asset cleanup requires Payload's PostgreSQL adapter.

Next.js and video-player dependencies are optional. See [Compatibility](#compatibility).

## Quick start

Create a Sanity project and a dataset for the assets managed by your Payload application.

Create a server-side Sanity API token with permissions appropriate to your configured storage operations.

```dotenv
SANITY_PROJECT_ID=your-project-id
SANITY_DATASET=media
SANITY_API_TOKEN=your-server-side-token
```

Add `sanityStorage()` to your existing Payload configuration's `plugins` array:

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'

sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  collections: {
    media: true,
  },
})
```

The plugin extends existing Payload upload collections. It does not create a media collection automatically.

A minimal upload collection:

```ts
import type { CollectionConfig } from 'payload'

export const Media: CollectionConfig = {
  slug: 'media',
  upload: true,
  fields: [],
}
```

Register the collection in your Payload configuration and configure application-specific access control as usual.

Regenerate the Payload Admin import map and generated types after changing the configuration. Apply the required Payload database schema changes before deploying to production.

> **Asset ownership:** Automatic Sanity asset cleanup is enabled by default. It requires PostgreSQL, a dedicated dataset, and coordinated writers. Set `deleteSanityAssets: false` when assets are shared with unrelated applications or their ownership cannot be established.

> **Public delivery:** Direct Sanity Content Lake asset URLs are public to anyone who knows the URL. Payload permissions do not make these URLs private. Do not use this storage model for confidential files requiring authenticated delivery.

The configuration excerpts below belong inside your existing `sanityStorage()` options. Retain the required project, dataset, and credentials.

## Storage

### Supported media

| Media                     | Sanity asset | Supported workflows                                           |
| ------------------------- | ------------ | ------------------------------------------------------------- |
| Images                    | Image asset  | Preview, optimization, crop, focal point, responsive delivery |
| Videos                    | File asset   | Preview, preparation, crop, focal point, poster, playback     |
| Audio                     | File asset   | Upload, metadata, native audio preview                        |
| Documents and other files | File asset   | Upload, metadata, supported document previews                 |

Images use Sanity's native image asset pipeline.

Videos, audio, and other files use Sanity's file asset pipeline. MIME metadata does not guarantee browser playback or decoding support.

Optional server preparation covers supported Admin editing operations. The package does not produce adaptive bitrate streams.

### Collection discovery

Omit `collections` to discover eligible Payload upload collections that do not already use another storage adapter.

To select collections explicitly:

```ts
collections: {
  media: true,
  documents: {
    folder: 'Company/Documents',
    alt: {
      enabled: false,
    },
  },
  privateUploads: false,
}
```

| Value                | Behavior                     |
| -------------------- | ---------------------------- |
| `true`               | Enable with default settings |
| `{}`                 | Enable with default settings |
| Options object       | Enable with overrides        |
| `false`              | Exclude the collection       |
| `{ enabled: false }` | Exclude the collection       |

Explicit collection slugs must identify existing upload collections.

Full storage mode does not overwrite an existing storage adapter.

### Storage modes

| Mode          | Behavior                                                                 |
| ------------- | ------------------------------------------------------------------------ |
| `full`        | Register the Sanity adapter and supported media-management functionality |
| `fields-only` | Register supported Sanity metadata fields without the storage adapter    |
| `off`         | Skip storage-adapter and metadata-field registration                     |

The default is `full`.

A Sanity token is required in full mode or when synchronization is enabled.

Configured synchronization hooks and endpoints may remain active outside full mode. The global `off` mode is not equivalent to explicitly excluding every collection from all plugin integration.

### Asset representation

The native Payload media document stores the primary Sanity asset snapshot at `sanity.asset`.

A video remains one Payload media document. Its optional poster is a separate Sanity image asset represented by `poster.sanity.asset`, with its frame timestamp at `poster.timestamp`.

Technical posters are not separate Payload media documents.

Payload's native upload fields remain authoritative for stored MIME type and available dimensions.

The root focal point is shared by the video and its poster.

The normalized frontend representation exposes presentation metadata without requiring consumers to read the complete provider snapshot. The poster frame timestamp is editorial metadata and is not part of the normalized frontend representation.

Unavailable technical metadata is not fabricated.

### Folder organization

Default logical folders:

| Asset role | Folder                    |
| ---------- | ------------------------- |
| Image      | `Payload/images`          |
| Video      | `Payload/videos`          |
| Audio      | `Payload/audio`           |
| File       | `Payload/files`           |
| Poster     | `Payload/videos/_posters` |

Configure global and collection-specific paths:

```ts
folders: {
  image: 'Assets/Images',
  video: 'Assets/Videos',
  audio: 'Assets/Audio',
  file: 'Assets/Files',
},
collections: {
  media: {
    folder: {
      image: 'Website/Images',
      video: 'Website/Videos',
      poster: 'Website/Posters',
    },
  },
  documents: {
    folder: 'Company/Documents',
  },
}
```

Folder resolution:

- `folders: false` disables folder assignment globally.
- A collection's `folder: false` disables assignment for that collection.
- An explicit collection string is an exact folder path, not a prefix for additional media-category directories.
- For category-based configuration, collection values override global values, then built-in defaults apply.
- A category value of `false` disables assignment for that category.
- Posters use a collection-specific poster path, then a global poster path, then the effective video folder with `/_posters` appended.
- When video folder assignment is disabled, poster assignment is also disabled unless explicitly configured.

Folders are logical `media.folder` documents used by compatible Sanity media tooling, such as `sanity-plugin-media`.

They are not Sanity Media Library directories, access-control boundaries, or storage buckets.

Folders are created lazily. Existing assets are not reorganized when configuration changes.

Sanity can deduplicate identical file contents. A shared asset retains its existing folder assignment instead of being moved for each new media record.

### Duplicate uploads

Set `dedupeUploads: true` to enable SHA-1 content-based duplicate detection for media creation in full mode.

The plugin rejects duplicate creation with a conflict. Existing media information is disclosed only when the requester has appropriate read access.

Duplicate detection is disabled by default.

This is separate from native Sanity asset deduplication: multiple Payload documents can reference the same Sanity asset.

### Upload limits

Configure byte limits globally or per collection:

```ts
uploadMaxSize: {
  default: 10 * 1024 * 1024,
  byType: {
    image: 20 * 1024 * 1024,
    video: 50 * 1024 * 1024,
    audio: 20 * 1024 * 1024,
    file: 10 * 1024 * 1024,
  },
},
collections: {
  media: {
    uploadMaxSize: {
      byType: {
        video: 80 * 1024 * 1024,
      },
    },
  },
}
```

A numeric value sets a common limit. An object can define a default and category-specific limits.

Collection values override corresponding global values.

There is no additional plugin-wide upload size limit unless configured. Payload, the selected transport, browser preparation, Sanity, and the hosting platform can impose independent limits.

File size and media classification are not substitutes for content validation, authorization, malware scanning, or application-specific upload security.

### Custom CDN origin

Set `cdnBaseUrl` to a compatible asset-delivery origin when your application uses a custom Sanity CDN domain or proxy.

The consumer helpers and Next.js image loader also support compatible custom origins.

Changing the configured origin is not an asset migration. Changing the Sanity project or dataset does not move previously stored asset bytes.

## Payload Admin

The plugin extends Payload's existing Admin interface and editorial workflows.

Native collection permissions, relationships, document saving, drafts, and versions remain in place.

### Media gallery

Browse upload collections using justified, grid, or native list layouts.

The enhanced gallery supports media-type filters, pagination, selection, bulk actions, and media-specific previews.

![Payload media gallery with selected assets and bulk actions](./docs/assets/media-selection.png)

Disable the enhanced gallery while retaining storage integration:

```ts
admin: {
  gallery: false,
}
```

Gallery configuration can also be overridden for individual collections.

### Media details

The media detail view combines asset previews, technical metadata, editorial fields, references, and supported editing tools.

![Payload media detail view](./docs/assets/media-detail.png)

Supported document previews include PDFs and compatible bounded text, Markdown, XML, JSON, and CSV responses.

Preview availability depends on the file type, browser, and response compatibility.

The plugin adds an editorial title input by default when the collection does not already define a title field.

### Image and video editing

The editor supports:

- Physical image cropping.
- Physical video cropping for supported sources.
- Visual focal point editing.
- Video poster frame selection and replacement.
- Supported browser-side media preparation.

Physical cropping changes the stored media bytes. Saving the edited document can create a replacement Sanity asset.

Focal point editing changes presentation metadata without replacing the underlying media file.

Frontend components do not repeat a physical crop already applied in Payload Admin.

The video editor previews the selected poster frame with the current crop in the browser. **Apply Changes** keeps the edit in the form. **Save** prepares the media and persists the document.

An obsolete asset remains protected while it is referenced by supported current records, drafts, or historical versions. See [Asset lifecycle](#asset-lifecycle).

Physical cropping is not secure redaction. Previously stored assets, historical references, backups, known URLs, and CDN caches may remain accessible.

### Video posters

A poster is a technical image associated with its owning video document, not a separate selectable Payload media record.

The editor selects a frame from the actual video and persists the confirmed poster with the media record.

Video and poster presentation share the root focal point.

Poster images use Sanity's native image asset pipeline and can therefore benefit from responsive CDN transformations.

Poster-only, focal-only, and editorial changes do not themselves require re-encoding the video.

### Admin video player

The default Admin video preview uses native video playback.

Applications can opt into the next-video preview:

```ts
admin: {
  videoPlayer: 'next-video',
}
```

This mode requires the optional `next-video` and `player.style` peers. The native preview does not require them.

### Localized metadata

Alternative text is injected by default unless the collection already defines an `alt` field.

When Payload localization is configured, injected localized fields use its content locales.

```ts
collections: {
  media: {
    alt: {
      required: true,
    },
    localizedFields: [
      {
        name: 'caption',
        label: 'Caption',
      },
      {
        name: 'description',
        label: 'Description',
        required: false,
      },
    ],
  },
  documents: {
    alt: {
      enabled: false,
    },
  },
}
```

Additional localized fields require Payload localization.

Names must not conflict with existing collection fields or plugin-managed fields.

The frontend uses the alternative text available in the populated media record. Consumers can override it with an explicit `alt` prop.

### Relationship previews

Upload relationships can display media previews inside Payload document forms.

Configure the default preview size globally:

```ts
admin: {
  previewSize: 'medium',
}
```

| Preset   | Dimensions  |
| -------- | ----------- |
| `small`  | 150 × 150   |
| `medium` | 320 × 320   |
| `large`  | 1600 × 1000 |

The default is `small`.

Custom dimensions are supported:

```ts
admin: {
  previewSize: {
    width: 480,
    height: 320,
  },
}
```

Override the preview size for an individual upload field:

```ts
import type { Field } from 'payload'

export const heroImage: Field = {
  name: 'heroImage',
  type: 'upload',
  relationTo: 'media',
  custom: {
    sanityStorage: {
      previewSize: 'large',
    },
  },
}
```

Single-media fields use native upload cards. Supported multi-media fields use the enhanced justified layout while retaining native edit, remove, and sort controls.

### Media references

The reference view displays supported Payload content relationships to the media record.

Displayed references respect the current user's access.

Reference-aware deletion protection separately checks references according to the asset lifecycle contract. The visible reference list is not proof that no other references exist.

### Sanity usage

The Admin usage drawer displays available Sanity project storage and bandwidth information.

It is available by default when applicable collections exist and the user satisfies its access policy.

Disable it with:

```ts
admin: {
  usage: false,
}
```

The global usage configuration supports:

- Custom authorization through `access`.
- Displayed plan presets: `free` or `growth`.
- Explicit storage and bandwidth quota overrides.
- Quota behavior such as `hard-limit` or `billable-overage`.

Quota values are expressed in bytes.

These settings affect displayed usage information. They do not change Sanity billing, enforce provider quotas, or guarantee protection against overage charges.

Usage metrics may be project-wide rather than limited to a dataset or Payload collection.

## Media preparation

In full mode, Admin automatically attempts to prepare supported images and videos. Browser processing is the default for both. The `processing` option selects where operations run. `optimization` selects automatic transformations, and `upload.transport` controls how bytes travel to Sanity.

### Processing modes

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity/server'

sanityStorage({
  projectId: 'your-project',
  dataset: 'media',
  token: process.env.SANITY_API_TOKEN!,
  processing: { default: 'server', video: 'browser' },
})
```

Use a mode string for both categories or an object with `default`, `image`, and `video`. Image and video overrides take precedence over `default`. An omitted option or empty object uses browser processing. Poster work follows the video mode. Focal changes update metadata independently of the selected engine.

Use the portable root entrypoint for browser-only deployments. The Node.js `/server` entrypoint supports both modes and their combinations. Server processing requires PostgreSQL and the current upload-session schema. A host running on workerd must use the portable root and browser processing. The optional Cloudflare upload Worker can still transfer bytes to Sanity for a Node.js host with server processing.

### Native engine installation

For server images, install Sharp in the Payload application's runtime dependencies:

```sh
bun add --exact sharp@0.35.5
# or
npm install --save-exact sharp@0.35.5
```

Sharp must have a native build for the host OS, architecture, and C library. The plugin uses its own Sharp integration without setting or replacing `payload.config.sharp`. On managed server-image collections, remove Payload image sizes, resize, format, trim, constructor, and metadata options that would duplicate processing. Other collections can keep the host's Sharp configuration.

For server video, install a matching executable FFmpeg and ffprobe pair that supports the seekable `fd` protocol, `libx264`, AAC, and MJPEG. Provision the binaries and their required shared libraries when building the application or its image. The default executable directory is `/usr/bin` on POSIX. Set `PAYLOAD_SANITY_FFMPEG_DIR` to an administrator-controlled absolute directory to override it. No binaries are included in this package. Server-video-only processing does not use Sharp. Startup verifies configured engines in full mode when there are managed collections.

For Vercel Node.js server video, stage the matching executables in `native-bin/bin` and the required shared libraries in `native-bin/lib` at build time. For a shared build with a relative loader path, keep one regular file per required library under its runtime SONAME, such as `libavcodec.so.62`. Keep the applicable license notices with the binaries. Tracing both a SONAME alias and the versioned file it points to can package the same library twice. Set `PAYLOAD_SANITY_FFMPEG_DIR` to the absolute path of the deployed `native-bin/bin` directory.

If your Payload REST route is `/api/[...slug]`, limit the Next.js trace include to that route and the staged files:

```js
outputFileTracingIncludes: {
  '/api/\\[\\.\\.\\.slug\\]': ['./native-bin/**/*'],
}
```

Check your production function trace and executable permissions after dependency or application changes. The measured Linux x64 build fits the standard function limit with limited headroom. See [deployment footprint measurements](./PERFORMANCE.md#vercel-deployment-footprint) for the tested FFmpeg distribution, exact sizes, and local execution evidence. Review the license and distribution obligations of the chosen binaries. Keep source uploads above the function's request limit on the configured external transport. [Next.js output tracing](https://nextjs.org/docs/app/api-reference/config/next-config-js/output) · [Vercel Functions limits](https://vercel.com/docs/functions/limitations)

### Default settings

| Setting                  | Default  |
| ------------------------ | -------- |
| Image maximum long edge  | 4096 px  |
| Video maximum long edge  | 1920 px  |
| Video maximum short edge | 1080 px  |
| Video maximum frame rate | 60 fps   |
| Video bitrate            | Adaptive |
| Video audio              | Retained |

Configure preparation directly:

```ts
optimization: {
  image: {
    maxLongEdge: 2560,
  },
  video: {
    maxLongEdge: 1920,
    maxShortEdge: 1080,
    maxFrameRate: 30,
    bitrate: 4_000_000,
    removeAudio: false,
  },
}
```

For silent background video, set `optimization.video.removeAudio: true`.

Set `optimization.image: false` or `optimization.video: false` to disable automatic preparation for that media type.

Set `optimization: false` to disable automatic image and video preparation.

### Image preparation

Supported single-frame JPEG, PNG, and WebP images can be resized and physically cropped in either mode.

Preparation respects the configured size limits and internal resource bounds.

Automatic image preparation is best-effort. Images that do not need resizing retain their original bytes. If a valid image cannot be safely transformed because its color profile or metadata cannot be preserved, or the configured engine lacks a required preparation capability, the Admin uploads the original bytes instead. The original must still pass content checks and the effective upload-size limit. Invalid images, cancellation, and upload-limit failures are not bypassed.

An explicit physical crop is a requested edit, so the Admin reports a preparation failure instead of silently uploading the uncropped original.

When supported, crop and resize operations can be combined into one encode.

The plugin does not generate a complete collection of local image-size derivatives for managed assets. Sanity CDN provides responsive image transformations during delivery.

### Video preparation

An original video can be stored when it meets collection, validation, size, and transport requirements. Storage does not require the browser to play or encode the video.

Automatic video optimization is best-effort. The Admin keeps compliant files, can remux compatible tracks without re-encoding, and uses H.264 in MP4 and AAC when safe encoding is needed. It retains an acceptable original when optional preparation is unsupported, exceeds its resource budget, or produces an invalid output. A selected poster can be kept with its original video rather than rebinding it during optional optimization.

Native playback depends on the browser and source. Selecting a poster uses a decoded frame and does not encode the video. Focal changes only update metadata. Neither operation requires normalizing the container or checking unrelated tracks for conversion.

Physical cropping requires a supported decoder and encoder. The editor checks the crop, color, track inventory, and output before applying it. If the crop fails, the original and saved metadata remain available. A crop can omit a verified timecode track linked to the source video, with a notification. Unknown tracks, captions, and additional video streams are protected from silent removal.

The explicit `removeAudio` policy requires verification that the result has no audio. The processor tries to copy the video without re-encoding when only audio removal is required. If it cannot meet the policy safely, it stops instead of uploading an original that may have audio.

Browser preparation uses Mediabunny and WebCodecs. Support depends on the input container and tracks, codecs, color and rotation metadata, resource limits, and successful range reads for remote sources. Processing progress, cancellation, and errors appear in Payload toasts.

Server video processing uses FFmpeg and verifies the result with ffprobe. The processor inspects supported MP4, MOV, WebM, and Matroska sources. Available codecs depend on the installed build. It may preserve the original or reject an explicit operation when stream, timing, display, or color information cannot be preserved. Native browser playback remains independent of server decoding. Seeking in the video editor currently uses browser playback, including in server mode.

Native processing accepts up to 32 MiB for images and 100 MiB for videos, subject to lower collection and transport limits. Image transformations are bounded to 25 million decoded pixels. Video operations are bounded to 9 million pixels, 120 seconds, and a frame work budget. Native processing uses at most two concurrent operations per plugin instance, a request-scoped deadline, and isolated temporary files. Browser preparation has separate resource limits. Neither mode provides adaptive streaming or guarantees playback compatibility.

### Server-side uploads

Automatic preparation in either mode applies to the Payload Admin workflow. With an external transport, the original is transferred to Sanity once and the processing request carries signed upload evidence. For an existing media document the request identifies its current stored asset. The native tools read bounded local files and do not receive URLs.

Server transforms finish before the document save begins. A validated result can be staged in Sanity and attached through the normal Save or Publish action. Native operations expire, and the save rechecks authorization and the owning source. A cancelled or expired result cannot be finalized. Application instances do not share native processes, so cancellation on another instance revokes authorization and may not immediately interrupt its process. The upload-session ledger holds processing claims and pins for five minutes. Expired records no longer pin assets. No automatic ledger-pruning job runs. Abandoned and uncertain assets can remain in Sanity. The package does not delete them on failure or cancellation. Coordinated cleanup continues to use its reference and ownership safeguards.

REST and Local API callers supply their own upload bytes.

Audio and generic files are not transformed by the image and video preparation pipeline.

Host collections that use native Payload image transformations still need their own Payload Sharp configuration.

On supported PostgreSQL transaction paths, physical API crops of existing JPEG, PNG, and WebP assets can use bounded Sanity CDN transformations without host Sharp.

Unsupported byte transformations are rejected rather than silently ignored.

## Asset population

The default population preset produces a normalized representation suitable for frontend media rendering.

```ts
populate: {
  preset: 'default',
}
```

| Option                | Default                              | Description                                                  |
| --------------------- | ------------------------------------ | ------------------------------------------------------------ |
| `preset`              | `default`                            | Select `default` or `full` population                        |
| `includeImageDetails` | `false`                              | Include additional available image metadata                  |
| `localPopulate`       | `true` for default, `false` for full | Apply the configured projection to supported Local API reads |

The `full` preset exposes a broader media selection.

Collection-specific population settings override corresponding global settings.

Additional image information can include palette data, BlurHash, and ThumbHash when present:

```ts
populate: {
  preset: 'default',
  includeImageDetails: true,
}
```

Supported Local API `find` and `findGlobal` operations apply the configured projection when `localPopulate` is enabled.

The Admin media detail workflow retains access to the complete document information required for editing.

### Explicit population

Use `fullPopulate()` when constructing an explicit Payload relationship population selection:

```ts
import { fullPopulate } from '@klnap/payload-storage-sanity'

const result = await payload.find({
  collection: 'posts',
  depth: 1,
  populate: {
    media: fullPopulate(),
  },
})
```

Use `createPopulate()` to establish reusable selection defaults:

```ts
import { createPopulate } from '@klnap/payload-storage-sanity'

const mediaPopulate = createPopulate({
  extend: {
    alt: true,
  },
  exclude: ['sanity.asset.metadata.exif'],
})
```

Both the factory defaults and returned population function support the public `PopulateOptions` contract.

```ts
type PopulateOptions = {
  extend?: PopulateSelect
  exclude?: string[]
}
```

`extend` uses Payload selection syntax. `exclude` accepts supported dot-separated paths.

The helper returns a Payload population selection, not fetched media records.

Use the actual collection slug in your Payload queries.

## Frontend

Frontend components consume populated Payload media relationships.

An unresolved relationship ID alone is not sufficient. Fetch the relationship using the appropriate Payload depth and population settings.

### Entry points

| Entry point              | Purpose                                                 |
| ------------------------ | ------------------------------------------------------- |
| `/consumers`             | Framework-neutral asset types and URL helpers           |
| `/consumers/next`        | Next.js media components, factories, and loader helpers |
| `/consumers/next/loader` | Default Next.js-compatible custom image loader          |

Storage-only applications do not need Next.js or video-player dependencies.

Next.js image rendering requires Next.js. Video rendering additionally requires:

```bash
bun add next-video player.style
# or
npm install next-video player.style
```

Install versions within the declared peer dependency ranges.

### Asset types

```ts
import type {
  Asset,
  ImageAsset,
  VideoAsset,
  AudioAsset,
  FileAsset,
} from '@klnap/payload-storage-sanity/consumers'
```

`Asset` is the canonical normalized frontend representation.

Common fields include:

| Field                              | Description                         |
| ---------------------------------- | ----------------------------------- |
| `id`                               | Payload document identity           |
| `url`                              | Asset delivery URL                  |
| `mimeType`                         | Stored MIME type                    |
| `filename`                         | Original or stored filename         |
| `filesize`                         | Available file size                 |
| `title`                            | Editorial title                     |
| `alt`                              | Alternative text                    |
| `caption`                          | Caption                             |
| `credit`                           | Credit                              |
| `focalX`, `focalY`                 | Shared normalized focal coordinates |
| `width`, `height`, `aspectRatio`   | Available presentation dimensions   |
| `lqip`                             | Low-quality image placeholder       |
| `palette`, `blurHash`, `thumbHash` | Optional image details              |
| `poster`                           | Optional poster presentation data   |

Localized text may be a string, a locale-keyed record, or null, according to the returned data.

Optional technical fields are not guaranteed to be present.

`ImageAsset`, `VideoAsset`, and `AudioAsset` describe MIME-specific media. `FileAsset` also permits generic or nullable MIME values, so the union is not a completely exclusive discriminator.

Components validate the runtime asset instead of relying solely on its TypeScript type.

These types describe normalized Payload records, not raw Sanity asset documents.

## SanityImage

`SanityImage` wraps native Next.js Image and delivers transformed assets through Sanity CDN.

```tsx
import { SanityImage } from '@klnap/payload-storage-sanity/consumers/next'
import type { ImageAsset } from '@klnap/payload-storage-sanity/consumers/next'

export function ArticleImage({ image }: { image: ImageAsset }) {
  return (
    <SanityImage
      asset={image}
      sizes='(max-width: 768px) 100vw, 768px'
      quality={85}
      style={{
        width: '100%',
        height: 'auto',
      }}
    />
  )
}
```

The component uses available intrinsic dimensions, stored alternative text, focal coordinates, and image placeholders.

Next.js produces responsive `srcset` candidates. The browser selects an appropriate candidate using the rendered layout, `sizes`, device pixel ratio, and browser conditions.

Sanity performs the requested CDN image transformations.

### Fill layout

```tsx
;<div
  style={{
    position: 'relative',
    aspectRatio: '4 / 3',
    overflow: 'hidden',
  }}
>
  <SanityImage asset={image} fill sizes='(max-width: 768px) 100vw, 33vw' quality={85} />
</div>
```

The parent must establish the layout dimensions and positioning.

Describe the actual rendered width in `sizes`. A full-width hero and a card in a grid should not necessarily request the same image candidate.

When intrinsic dimensions are unavailable, the component can use fill layout. The application remains responsible for establishing a suitable container.

### Package-specific options

| Prop                  | Behavior                                                   |
| --------------------- | ---------------------------------------------------------- |
| `asset`               | Populated asset or supported mapped record                 |
| `assetMapping`        | Map application-owned records to the expected asset shape  |
| `cdnBaseUrl`          | Compatible custom asset-delivery origin                    |
| `fallback`            | Alternative content for missing, invalid, or failed images |
| `fallbackAlt`         | Alternative text when saved text is unavailable            |
| `disableFocal`        | Disable managed focal positioning                          |
| `disablePlaceholder`  | Disable managed placeholder behavior                       |
| `placeholderFallback` | Control the generated neutral placeholder fallback         |

Use `fallback={null}` to disable the fallback.

The component uses stored LQIP when available and can generate a neutral placeholder otherwise. Set `placeholderFallback={false}` to disable only the generated fallback.

By default, the image uses cover framing with stored focal coordinates. Native `style.objectFit` and `style.objectPosition` can adjust presentation.

A physical editor crop is already part of the stored asset and is not applied again.

### Native Next.js behavior

Supported native Next.js Image props remain available, including:

- `alt`, `width`, `height`, and `fill`.
- `sizes` and `quality`.
- `loading`, `preload`, and `fetchPriority`.
- `placeholder`, `blurDataURL`, and `decoding`.
- `className`, `style`, callbacks, and refs.

The wrapper manages `src` and `overrideSrc`; callers do not supply them independently.

Use an explicit `alt=""` for decorative images.

Loading priority remains caller-controlled. Preload only genuinely critical images rather than entire media galleries.

Use Client Components when passing browser event handlers or other client-only values.

See `SanityImageProps` and the [Next.js Image documentation](https://nextjs.org/docs/app/api-reference/components/image) for the complete native property contract.

### Image component factory

Create a reusable application-specific image component:

```tsx
import { createSanityImage } from '@klnap/payload-storage-sanity/consumers/next'

export const AppImage = createSanityImage({
  fallback: <span>Image unavailable</span>,
})
```

The factory supports shared default asset mappings and fallback configuration.

Render-time properties can override supported factory defaults.

Use the exported `CreateSanityImageOptions` and `SanityImageProps` types for application-owned asset shapes.

## SanityVideo

`SanityVideo` connects normalized Payload video records to native next-video components.

It provides validated Sanity file URLs, available dimensions, responsive posters, and focal positioning.

The underlying video implementation remains next-video and Media Chrome. The package does not implement a separate player API.

### Player mode

Player mode is the default and uses `next-video/player`.

```tsx
import { SanityVideo } from '@klnap/payload-storage-sanity/consumers/next'
import type { VideoAsset } from '@klnap/payload-storage-sanity/consumers/next'

export function Recording({ video }: { video: VideoAsset }) {
  return <SanityVideo asset={video} controls preload='none' />
}
```

| Prop          | Default  |
| ------------- | -------- |
| `mode`        | `player` |
| `controls`    | `true`   |
| `autoPlay`    | `false`  |
| `muted`       | `false`  |
| `loop`        | `false`  |
| `playsInline` | `true`   |
| `preload`     | `none`   |

Supported native player props, controls, events, themes, slots, accessibility attributes, children, and refs follow the installed next-video contract.

### Background mode

Background mode explicitly selects `next-video/background-player`.

```tsx
;<SanityVideo asset={video} mode='background' autoPlay muted loop playsInline preload='none' />
```

The native background implementation provides muted autoplay, looping, and inline playback defaults.

Explicit supported values take precedence.

Background mode does not expose ordinary player controls or player-only theme configuration.

It is not the ordinary player with its controls hidden.

Browsers may reject autoplay. Applications are responsible for reduced-motion preferences, meaningful pause mechanisms, and playback coordination across multiple or offscreen videos.

### Layout

```tsx
;<div
  style={{
    position: 'relative',
    aspectRatio: '16 / 9',
    overflow: 'hidden',
  }}
>
  <SanityVideo asset={video} fill objectFit='cover' />
</div>
```

Without fill, the player can use the stored dimensions for its aspect ratio.

With fill, the application establishes the parent dimensions and position.

Supported framing modes are `cover` and `contain`.

Ordinary non-fill player presentation defaults to contain. Fill and background presentation default to cover.

Cover uses the stored focal point. Contain preserves the complete frame.

Native style properties can override the default framing.

These controls affect presentation, not the encoded video bytes.

### Managed posters

When a video has a stored Sanity poster, the wrapper renders it through `SanityImage`.

```tsx
;<SanityVideo
  asset={video}
  preload='none'
  poster={{
    sizes: '(max-width: 768px) 100vw, 768px',
    quality: 85,
    loading: 'lazy',
  }}
/>
```

The managed poster supports responsive sizing, image quality, placeholders, loading priority, styles, and accessibility options.

For a critical poster, use an appropriate `sizes` value and native image preload configuration.

Poster image loading and video preload are independent.

### Custom posters

A native poster URL or `StaticImageData` can replace the stored poster:

```tsx
;<SanityVideo asset={video} poster='/images/video-cover.jpg' />
```

Custom poster content can use the native player slot:

```tsx
;<SanityVideo asset={video}>
  <SanityImage slot='poster' asset={coverImage} sizes='(max-width: 768px) 100vw, 768px' />
</SanityVideo>
```

Poster source precedence:

1. Consumer-provided content with `slot="poster"`.
2. Explicit native poster URL or static-image data.
3. Stored Sanity poster.

Native URL and static-image posters bypass the managed Sanity image renderer.

Consumer-owned slot content follows the selected native player's behavior.

### Video loading

| Setting               | Purpose                                     |
| --------------------- | ------------------------------------------- |
| Video `preload`       | Browser hint for loading video media        |
| Poster `loading`      | Managed poster image loading                |
| Poster `preload`      | Early loading of a critical managed poster  |
| `posterFetchPriority` | Supported native or managed poster priority |
| `autoPlay`            | Attempt to start playback                   |

The default video preload is `none`.

This does not guarantee zero network requests. Starting playback or enabling autoplay can cause the browser to load the video.

A preloaded poster does not imply a preloaded video.

Sanity videos are ordinary file assets. Playback, seeking, codec support, and bandwidth behavior depend on the file, browser, and delivery conditions.

See `SanityVideoProps` and the [next-video documentation](https://next-video.dev/docs) for the mode-specific native property contract.

## SanityImageOrVideo

Use `SanityImageOrVideo` when a populated Payload relationship can contain either an image or a video.

```tsx
import { SanityImageOrVideo } from '@klnap/payload-storage-sanity/consumers/next'
import type { Asset } from '@klnap/payload-storage-sanity/consumers/next'

export function MediaCard({ media }: { media: Asset }) {
  return (
    <div
      style={{
        position: 'relative',
        aspectRatio: '4 / 3',
        overflow: 'hidden',
      }}
    >
      <SanityImageOrVideo
        asset={media}
        fill
        sizes='(max-width: 768px) 100vw, 33vw'
        quality={85}
        video={{
          mode: 'background',
          poster: {
            loading: 'lazy',
          },
        }}
      />
    </div>
  )
}
```

The dispatcher classifies the runtime MIME type.

Only the selected media branch renders. The video branch is loaded asynchronously.

Audio, generic files, invalid records, and missing relationships use the supplied fallback.

### Branch-specific configuration

```tsx
;<SanityImageOrVideo
  asset={media}
  fill
  sizes='(max-width: 768px) 100vw, 50vw'
  quality={85}
  image={{
    loading: 'lazy',
    quality: 90,
  }}
  video={{
    mode: 'player',
    preload: 'none',
    poster: {
      quality: 75,
      loading: 'lazy',
    },
  }}
  fallback={<span>Media unavailable</span>}
/>
```

| Shared option | Image branch                | Video branch              |
| ------------- | --------------------------- | ------------------------- |
| `fill`        | Image layout                | Video layout              |
| `sizes`       | Responsive image candidates | Managed poster candidates |
| `quality`     | Image quality               | Managed poster quality    |

Branch-specific values override inherited options.

Explicit `false` values are preserved. Undefined overrides inherit shared or default values.

Image and poster quality settings do not change video resolution, bitrate, or encoding quality.

Image-specific properties do not become video playback properties.

Use separate components when the asset category is already known or when the rendering and loading requirements differ substantially.

See the exported `SanityImageOrVideoProps` type.

## Asset utilities

### Image and video URLs

Use the framework-neutral entrypoint to construct asset URLs without React or Next.js:

```ts
import { buildSanityImageUrl, buildSanityVideoUrl } from '@klnap/payload-storage-sanity/consumers'

const imageUrl = buildSanityImageUrl(image, {
  width: 1200,
  quality: 85,
})

const videoUrl = buildSanityVideoUrl(video)
```

`buildSanityImageUrl()` accepts supported populated media records, normalized assets, Sanity image references, and compatible asset URLs.

It returns a transformed URL or `null`.

Supported options include:

- `width`
- `height`
- `fit`
- `quality`
- `rect`
- `autoFormat`
- `client`
- `cdnBaseUrl`

For an image reference without a stored URL or asset path, provide a Sanity client configured with the relevant project and dataset.

`buildSanityVideoUrl()` validates the media kind and trusted Sanity file URL, returning a direct URL or `null`.

Neither helper uploads media, renders responsive markup, makes direct URLs private, or produces adaptive streaming manifests.

### Sanity client

```ts
import { createSanityClient } from '@klnap/payload-storage-sanity/client'

const client = createSanityClient({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
})
```

The factory supports `projectId`, `dataset`, `token`, `apiVersion`, and `resolveFetch`.

Compatible client instances are cached. A custom fetch override bypasses client caching.

The entrypoint also exports `SANITY_IMAGE_METADATA_EXTRACT`, the package's image metadata extraction configuration.

Constructing a public asset URL from a valid reference does not require an authenticated API request or a write token.

### Next.js image loaders

```ts
import {
  createSanityImageLoader,
  sanityImageLoader,
} from '@klnap/payload-storage-sanity/consumers/next'

export const loader = createSanityImageLoader({
  cdnBaseUrl: 'https://images.example.com',
})
```

The loader translates native Next.js image-loader inputs into Sanity CDN URLs with the requested width and quality.

For a globally configured Next.js custom image loader, the dedicated `/consumers/next/loader` entrypoint provides the default loader export.

A global Next.js loader also affects unrelated native Image usage in the application.

Prefer `SanityImage` when the complete stored asset integration is needed, including dimensions, alternative text, focal positioning, and placeholders.

Do not combine independent image transformation layers without a concrete reason.

### Folder assignment

The server-side folder utility can organize an existing Sanity asset:

```ts
import { assignSanityAssetFolder } from '@klnap/payload-storage-sanity/folders'

await assignSanityAssetFolder(client, assetId, 'Brand/Campaign')
```

The supplied client must have appropriate mutation permissions.

The helper creates or resolves the logical folder hierarchy and assigns the asset according to the package's folder rules.

It does not move asset bytes or create Sanity Media Library directories.

## Asset lifecycle

Payload and Sanity are separate systems. The plugin coordinates their lifecycle without claiming a distributed atomic transaction.

### Upload and replacement

An upload creates or resolves a native Sanity asset before its identity and metadata are persisted in Payload.

If the Payload write fails after a successful remote upload, an unreferenced Sanity asset can remain.

A successful upload does not prove exclusive ownership because Sanity can deduplicate identical file contents.

When an asset is replaced, physically cropped, or removed, cleanup of the previous asset is recorded within the Payload transaction.

Remote deletion runs only after a successful commit.

A rolled-back Payload mutation does not authorize remote deletion.

### Reference protection

`preventDeleteWhenReferenced` defaults to `true`.

It protects Payload media records from deletion while supported content references exist.

Collection-specific settings can override the global policy.

Reference protection for Payload media records is separate from automatic cleanup of the underlying Sanity assets.

Current records, drafts, historical versions, and supported references remain relevant when media can be restored or reused.

Native Payload version restoration preserves supported historical asset snapshots, focal metadata, and poster information.

Reference scans are bounded. Cleanup fails closed when the required reference checks cannot be completed reliably.

### Automatic remote cleanup

`deleteSanityAssets` defaults to `true`.

Automatic cleanup is installed for managed collections in full storage mode when enabled.

It requires PostgreSQL transaction participation.

The plugin records cleanup work in the hidden `sanity-storage-asset-cleanup` collection within the Payload mutation transaction.

The cleanup runner uses:

- PostgreSQL transaction and advisory coordination.
- Full Sanity project, dataset, and asset identity.
- Supported current Payload records and historical versions.
- Poster asset references.
- Supported Payload content references.
- Revision-conditioned remote deletion.

Sanity enforces strong document references. Weak Sanity references do not prevent remote deletion.

A confirmed deletion or already-missing asset completes the cleanup operation.

A relevant reference retains the asset.

A failed cleanup after a successful Payload commit does not roll back that committed Payload mutation.

### Ownership requirements

Automatic remote cleanup is intended for datasets dedicated to assets managed by participating, coordinated plugin writers.

The plugin cannot discover:

- Arbitrary references expressed only as external URLs.
- References in unrelated applications or databases.
- Uncoordinated writers.
- Every possible application-specific reference structure.

Disable automatic remote deletion when ownership is shared or uncertain:

```ts
deleteSanityAssets: false
```

This preserves underlying Sanity assets when Payload records are removed or replaced.

It does not disable Payload access control or make direct Sanity URLs private.

Deploy the current Payload schema, including the hidden cleanup collection, before enabling cleanup in production.

Coordinate all participating writers. Database backups alone cannot restore deleted remote asset files.

### Cleanup reconciliation

With Payload's default API prefix, the cleanup endpoint is:

```text
POST /api/sanity-storage/assets/reconcile
```

The endpoint processes eligible server-owned outbox records. It does not accept arbitrary asset identities for deletion.

The default reconciliation batch is 100 records, with a maximum of 500.

Work is processed sequentially.

The response reports:

- `attempted`
- `deleted`
- `retained`
- `failed`
- `remaining`

The configured `sync.access` authorization policy applies when provided. Otherwise, the default Admin authorization policy applies.

The package does not provide an automatic retry scheduler, retry backoff policy, or maximum-attempt policy for cleanup reconciliation.

Applications can invoke the authorized endpoint through their own operational workflow.

Do not assume that queued work is retried automatically on a fixed schedule.

### Unknown deletion outcomes

A timeout, process crash, or ambiguous remote response can leave the outcome of a Sanity deletion unknown.

The durable unresolved record blocks reuse of that exact asset identity.

Unrelated asset identities remain usable.

Time passing, process restarts, expired locks, transaction-ID conflicts, or ordinary asset reads do not establish that an outstanding remote mutation can no longer execute.

Do not automatically clear unresolved records.

The package does not guarantee exactly-once deletion or cross-system atomicity.

### Resolve an unknown deletion

The hidden outbox row records the affected project, dataset, asset ID, transaction ID, and the unresolved deletion error.

Use positive evidence to resolve the exact operation:

1. Read the outbox row and record its ID, full asset identity, and transaction ID. Do not change the transaction ID or expected revision.
2. With authorized Sanity read credentials, inspect the History API for the exact asset and transaction. For example:

   ```text
   GET /data/history/{dataset}/transactions/{assetId}?excludeContent=true&fromTransaction={transactionId}
   ```

3. Accept the result only when it contains that exact transaction ID and a mutation deleting that exact asset document.
4. If the history entry is absent, expired, inaccessible, or does not show the exact deletion, retain the unresolved block.
5. After obtaining exact positive confirmation, stop all application writers and cleanup executors sharing the database and dataset.
6. Back up the affected row. Re-read it using privileged Payload Local API access and confirm that the unresolved marker, transaction ID, and asset identity remain unchanged.
7. Remove only that exact outbox row through the application's privileged Payload Local API.
8. Resume coordinated writers and cleanup executors.

Do not introduce a generic force-unlock operation.

Absence of history is not proof that the original request was never sent. History availability and retention depend on the Sanity plan.

When authoritative positive evidence cannot be obtained, safe automatic resolution may be unavailable. Retain the block and use different bytes until the operation can be investigated.

## Sanity synchronization

Optional synchronization reconciles Payload media records with supported Sanity asset events.

It is disabled by default.

```ts
sync: {
  enabled: true,
  webhook: {
    secret: process.env.SANITY_WEBHOOK_SECRET!,
  },
  onDeleted: 'mark',
}
```

Synchronization requires a server-side Sanity token.

A configured webhook requires its private verification secret.

### Webhook

With Payload's default API prefix, configure the corresponding Sanity webhook to send supported signed asset events to:

```text
POST /api/sanity-storage/sync/webhook
```

The integration verifies the Sanity webhook signature.

Webhook configuration supports a collection restriction and a maximum request body size. The default maximum is 262144 bytes.

### Deleted assets

| `onDeleted` | Behavior                                                                                                                          |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `mark`      | Set the matching Payload records' synchronization status to `deleted` while retaining the records                                 |
| `delete`    | Remove matching Payload records after confirming that the remote asset is missing and coordinated reference checks permit removal |

The default is `mark`.

This concerns assets already deleted in Sanity.

It is separate from `deleteSanityAssets`, which coordinates deletion of remote assets following Payload media mutations.

An external upload transport cannot be combined with an active synchronization webhook configured with `onDeleted: 'delete'`.

### Reconciliation

Authorized synchronization reconciliation is available through:

```text
POST /api/sanity-storage/sync/reconcile
```

Supported request options include `dryRun`, `limit`, `maxRows`, and `page`.

Configure a collection restriction with `sync.reconcile.collection`, or disable synchronization reconciliation with `sync.reconcile: false`.

The `sync.access` option supports a custom authorization policy.

Synchronization reconciliation is distinct from cleanup outbox reconciliation. It does not replace transaction-aware remote deletion safeguards.

All plugin-owned Payload endpoints are mounted under `/sanity-storage` within the application's configured Payload API prefix.

## Upload transports

The default transport sends file bytes through Payload directly to Sanity.

An optional external transport transfers supported browser upload bytes outside the Payload application request.

Payload continues to own:

- Authorization.
- Collection policy.
- Upload and replacement identity.
- Metadata validation.
- Folder assignment.
- Media document persistence.
- Asset lifecycle.

The external transport moves bytes. It does not replace Payload access control, Sanity storage, or Sanity CDN delivery.

REST and Local API uploads continue to use their supported server-side upload paths.

### Cloudflare Worker

Cloudflare is optional.

Install and configure the Worker transport when the hosting platform's request-body limits make direct browser uploads through Payload unsuitable.

The supported external transport requires PostgreSQL transaction and unique-claim coordination.

Initialize the Worker project from an application with the package installed:

```bash
bunx payload-storage-sanity init cloudflare-worker
# or
npm exec -- payload-storage-sanity init cloudflare-worker
```

The CLI creates a Worker project under `workers/payload-sanity-storage` by default.

Configure Payload:

```dotenv
SANITY_UPLOAD_WORKER_URL=https://your-worker.example.com
SANITY_UPLOAD_SECRET=your-private-shared-secret
```

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'
import { cloudflareTransport } from '@klnap/payload-storage-sanity/cloudflare-transport'

sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  upload: {
    transport: cloudflareTransport({
      workerUrl: process.env.SANITY_UPLOAD_WORKER_URL!,
      secret: process.env.SANITY_UPLOAD_SECRET!,
      maxSizeBytes: 50 * 1024 * 1024,
    }),
  },
})
```

The generated Worker uses the package's dedicated runtime entrypoint:

```ts
export { default } from '@klnap/payload-storage-sanity/cloudflare'
```

Worker configuration:

| Variable               | Purpose                                      |
| ---------------------- | -------------------------------------------- |
| `SANITY_API_TOKEN`     | Private Sanity write token                   |
| `SANITY_UPLOAD_SECRET` | Private signing secret shared with Payload   |
| `SANITY_API_VERSION`   | Optional Sanity API version override         |
| `ALLOW_LOCAL_HTTP`     | Optional loopback-only development allowance |

The project and dataset are bound by signed upload claims rather than selected through untrusted browser configuration.

Payload and the Worker can use separate Sanity tokens.

Never expose write tokens or the signing secret to the browser.

Use HTTPS in production.

### CLI

The package provides the `payload-storage-sanity` executable.

```text
payload-storage-sanity init cloudflare-worker
  [--name <worker-name>]
  [--dir <directory>]
  [--no-local-secrets]

payload-storage-sanity deploy cloudflare
  [--env <environment>]
  [--secrets-file <dotenv-file> | --secrets-from-env]
```

Initialization generates the Worker entrypoint, Wrangler configuration, package manifest, local secret example, ignored-file configuration, and setup documentation.

It can create a private `.dev.vars` file with a generated signing secret.

Use `--no-local-secrets` when credentials are managed elsewhere.

Re-running initialization preserves existing secret configuration.

Deployment uses the generated project's deployment workflow and existing Wrangler authentication.

The default deployment secret file is `.env.deploy`, or `.env.deploy.<environment>` for an explicitly selected environment.

Use `--secrets-file` for an alternative secret file or `--secrets-from-env` for secrets supplied by a CI runner or secret manager.

These two options are mutually exclusive.

Follow the generated Worker's setup instructions for deployment and environment configuration.

### Upload limits

The Cloudflare transport factory defaults to 50 MiB.

The Worker enforces a maximum body size of 100,000,000 bytes.

Poster transfers have an additional 10 MiB limit.

Application, Worker, Cloudflare plan, and Sanity limits can impose lower effective limits.

Streaming reduces the need to buffer complete uploads in Worker memory. It does not provide unlimited upload capacity.

### Upload protocol

The external transport lifecycle is:

1. Payload authorizes the operation and issues a signed, scoped upload ticket.
2. The external transport verifies the ticket and obtains a durable claim.
3. The transport streams bounded file bytes to the authorized Sanity target.
4. It returns a signed, operation-bound upload receipt.
5. Payload verifies the result and rechecks authorization.
6. Payload finalizes the authorized media record.

The protocol uses the following paths within the relevant runtime:

| Path                             | Runtime           |
| -------------------------------- | ----------------- |
| `/sanity-storage/upload/tickets` | Payload           |
| `/sanity-storage/upload/claim`   | Payload           |
| `/sanity-storage/upload`         | Cloudflare Worker |

Payload paths use the configured Payload API prefix.

Protocol version 1 supports ordinary asset transfers.

Protocol version 2 additionally supports poster transfers with claims bound to the owning video, source asset, and poster operation.

Upload tickets are short-lived. The current implementation uses a five-minute ticket lifetime, a maximum accepted ticket lifetime of ten minutes, and bounded finalization grace of fifteen minutes.

The hidden upload-session collection provides durable claim and replay records.

Finalization coordinates the media mutation and replay record within one Payload transaction.

A retry of an already-finalized operation returns its committed result rather than creating another media mutation.

An uncertain transfer or failed finalization can leave an unfinalized Sanity asset. Such assets are not generic rollback deletion targets.

Do not assume that expired upload-session records are automatically purged.

Do not silently fall back to another upload transport after an external transfer error.

Deploy the current Payload schema, including the required upload-session collection, before enabling an external transport.

### Custom transport

Implement the public `UploadTransport` contract to use independently managed transfer infrastructure:

```ts
import type { UploadTransport } from '@klnap/payload-storage-sanity'

const transport: UploadTransport = {
  endpoint: 'https://upload.example.com',
  maxSizeBytes: 50_000_000,
  protocolVersion: 2,
  secret: process.env.SANITY_UPLOAD_SECRET!,
}
```

Pass the configuration as `upload.transport` in `sanityStorage()`.

The endpoint must implement the package's signed ticket, claim, transfer, and receipt protocol. An arbitrary upload URL is not sufficient.

The public `/upload-protocol` entrypoint provides:

- `SANITY_UPLOAD_PROTOCOL_VERSION`
- `SANITY_UPLOAD_POSTER_PROTOCOL_VERSION`
- `SANITY_UPLOAD_CLAIM_PATH`
- `SANITY_UPLOAD_TICKET_PATH`
- `signSanityUploadTicket`
- `verifySanityUploadTicket`
- `signSanityUploadReceipt`
- `verifySanityUploadReceipt`
- `verifySanityClientUploadContext`

Use the exported protocol types and exact function declarations when implementing a custom transport.

Preserve operation binding, authorization, expiry, replay protection, size limits, target validation, and receipt integrity.

The browser must never receive private Sanity credentials or the transport signing secret.

Local Wrangler/workerd verification is not proof of hosted Cloudflare or live Sanity behavior. Validate deployment-specific limits, credentials, origins, and runtime behavior in your own environment.

## Configuration reference

The complete public configuration contract is exported as `SanityStorageOptions`.

### Global options

| Option                        | Default               | Description                                                       |
| ----------------------------- | --------------------- | ----------------------------------------------------------------- |
| `projectId`                   | Required              | Sanity project identifier                                         |
| `dataset`                     | Required              | Sanity dataset                                                    |
| `token`                       | Conditional           | Server-only API token; required in full mode or with enabled sync |
| `apiVersion`                  | `2026-01-01`          | Sanity API version                                                |
| `resolveFetch`                | Sanity client default | Custom supported HTTP transport                                   |
| `cdnBaseUrl`                  | Sanity CDN origin     | Compatible asset-delivery origin                                  |
| `mode`                        | `full`                | Integration mode                                                  |
| `collections`                 | Auto-discovered       | Enabled upload collections and overrides                          |
| `populate`                    | Default preset        | Relationship population configuration                             |
| `sync`                        | Disabled              | Sanity synchronization                                            |
| `dedupeUploads`               | `false`               | Reject duplicate media creation                                   |
| `preventDeleteWhenReferenced` | `true`                | Protect referenced Payload media records                          |
| `deleteSanityAssets`          | `true`                | Enable post-commit remote cleanup                                 |
| `uploadMaxSize`               | Unset                 | Global and per-type byte limits                                   |
| `folders`                     | Built-in paths        | Logical folder configuration                                      |
| `processing`                  | `browser`             | Global or per-media processing mode                               |
| `optimization`                | Enabled in full mode  | Automatic Admin media preparation                                 |
| `upload.transport`            | Internal              | Optional external transport                                       |
| `admin`                       | Admin defaults        | Admin media-management configuration                              |

### Collection options

| Option                        | Default              | Description                                             |
| ----------------------------- | -------------------- | ------------------------------------------------------- |
| `enabled`                     | `true`               | Enable or exclude the collection                        |
| `admin`                       | Global settings      | Supported collection-specific Admin overrides           |
| `alt.enabled`                 | `true`               | Inject alternative-text field                           |
| `alt.required`                | `false`              | Require alternative text                                |
| `localizedFields`             | Empty                | Additional localized text fields                        |
| `disableLocalStorage`         | `true`               | Disable local upload storage                            |
| `prefix`                      | Unset                | Storage adapter key prefix                              |
| `disablePayloadAccessControl` | `true`               | Disable Payload access checks for adapter file delivery |
| `preventDeleteWhenReferenced` | Global setting       | Protect referenced media records                        |
| `populate`                    | Global settings      | Population overrides                                    |
| `uploadMaxSize`               | Global limits        | Collection-specific byte limits                         |
| `folder`                      | Global folder policy | Collection folder overrides                             |

Disabling adapter file-delivery access checks does not disable ordinary collection access control.

Setting `disablePayloadAccessControl: false` allows generated Payload file URLs to use Payload access checks. It does not make an already-exposed direct Sanity CDN URL private.

### Admin options

| Option             | Default                      | Scope                               |
| ------------------ | ---------------------------- | ----------------------------------- |
| `gallery`          | `true`                       | Global and collection               |
| `titleInput`       | `true`                       | Global and collection               |
| `uploadBusyShield` | `true`                       | Global and collection               |
| `videoPlayer`      | `native`                     | Global and collection               |
| `previewSize`      | `small`                      | Global, with upload-field overrides |
| `usage`            | Enabled when applicable      | Global                              |
| `usage.access`     | Default native access policy | Global                              |
| `usage.plan`       | Optional                     | Global                              |
| `usage.quotas`     | Optional                     | Global                              |

### Synchronization options

| Option                     | Default                         | Description                             |
| -------------------------- | ------------------------------- | --------------------------------------- |
| `enabled`                  | `false`                         | Enable synchronization                  |
| `webhook`                  | Optional                        | Configure signed webhook handling       |
| `webhook.secret`           | Required for configured webhook | Private verification secret             |
| `webhook.collection`       | Unset                           | Restrict webhook collection             |
| `webhook.maxBodySizeBytes` | 262144                          | Maximum webhook body size               |
| `reconcile`                | Enabled with sync               | Reconciliation settings or `false`      |
| `reconcile.collection`     | Unset                           | Restrict reconciliation collection      |
| `onDeleted`                | `mark`                          | Mark or delete matching Payload records |
| `access`                   | Default Admin policy            | Custom reconciliation authorization     |

### Preparation options

| Option                            | Default              |
| --------------------------------- | -------------------- |
| `optimization.image`              | Enabled in full mode |
| `optimization.image.maxLongEdge`  | 4096                 |
| `optimization.video`              | Enabled in full mode |
| `optimization.video.maxLongEdge`  | 1920                 |
| `optimization.video.maxShortEdge` | 1080                 |
| `optimization.video.maxFrameRate` | 60                   |
| `optimization.video.bitrate`      | Adaptive             |
| `optimization.video.removeAudio`  | `false`              |

### Transport options

`UploadTransport` requires:

| Option            | Description                         |
| ----------------- | ----------------------------------- |
| `endpoint`        | Authorized external upload endpoint |
| `maxSizeBytes`    | Maximum allowed transfer size       |
| `protocolVersion` | `1` or `2`                          |
| `secret`          | Private signing secret              |

The `cloudflareTransport()` factory accepts:

| Option         | Default  |
| -------------- | -------- |
| `workerUrl`    | Required |
| `secret`       | Required |
| `maxSizeBytes` | 50 MiB   |

Use the exported TypeScript declarations for exact accepted nested types, access callbacks, and configuration constraints.

## Public API

All entrypoints below are relative to `@klnap/payload-storage-sanity`.

| Entry point              | Main public functionality                                                                                                               |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Root                     | `sanityStorage`, `createPopulate`, `fullPopulate`, configuration and asset types                                                        |
| `/server`                | Node.js plugin entrypoint with optional native image and video processing                                                               |
| `/admin`                 | Payload Admin components                                                                                                                |
| `/admin/video`           | Optional next-video Admin preview                                                                                                       |
| `/client`                | `createSanityClient`, `SANITY_IMAGE_METADATA_EXTRACT`                                                                                   |
| `/folders`               | `assignSanityAssetFolder`                                                                                                               |
| `/upload-protocol`       | Versioned upload protocol constants, signing and verification functions, protocol types                                                 |
| `/cloudflare-transport`  | `cloudflareTransport`, `CloudflareTransportOptions`                                                                                     |
| `/cloudflare`            | Default Worker handler, `handleCloudflareUpload`, `CloudflareUploadEnvironment`                                                         |
| `/consumers`             | Framework-neutral asset types, image and video URL helpers                                                                              |
| `/consumers/next`        | `SanityImage`, `SanityVideo`, `SanityImageOrVideo`, `createSanityImage`, `createSanityImageLoader`, `sanityImageLoader`, consumer types |
| `/consumers/next/loader` | Default Next.js-compatible image loader                                                                                                 |
| `/styles/admin.css`      | Admin stylesheet                                                                                                                        |

### Configuration and population types

The root entrypoint exports:

- `SanityStorageOptions`
- `SanityStorageCollectionOptions`
- `SanityStorageLocalizedField`
- `SanityStorageMode`
- `SanityStorageUploadMaxSizeInput`
- `AssetOptimizationOptions`
- `ImageOptimizationOptions`
- `VideoOptimizationOptions`
- `UploadTransport`
- `PreviewSize`
- `ProcessingMode` and `ProcessingOptions`
- `PopulateOptions`
- `PopulateSelect`
- `PopulateFn`
- Canonical asset types

### Admin components

The `/admin` entrypoint exports:

- `UploadFieldPreview`
- `GalleryList`
- `SanityStorageStyles`
- `AssetUpload`
- `MediaUploadBusyShield`
- `AssetPreviewFrame`
- `MediaReferences`
- `SanityUsageAction`

The `/admin/video` entrypoint exports `AssetUploadNextVideo`.

These components are intended for Payload Admin integration and customization, not storefront media rendering.

The plugin registers its Admin stylesheet automatically. Custom integrations can explicitly import:

```ts
import '@klnap/payload-storage-sanity/styles/admin.css'
```

### Runtime boundaries

The root storage entrypoint belongs in the Payload server configuration.

Frontend applications should import from `/consumers` or `/consumers/next`.

The dedicated Worker entrypoint is intended for the Cloudflare Worker runtime.

Do not import the entire Payload plugin into a frontend-only consumer or Worker.

Keep credentials and server-only configuration outside browser bundles.

## Security

Direct Sanity Content Lake asset URLs are public, including assets in private datasets.

Payload access control can restrict media records and access-controlled Payload file delivery. It cannot revoke or privatize an already-exposed direct CDN URL.

Keep Sanity write tokens, webhook secrets, and transport signing secrets server-side.

Do not expose them through public environment variables, browser props, client bundles, logs, or error messages.

Browser media preparation is not a security validation boundary.

Physical crops are not secure redaction.

Automatic cleanup requires coordinated asset ownership. Never bypass unresolved-deletion safeguards to make a previously blocked identity reusable.

The package does not provide authenticated Sanity Media Library asset delivery, signed private CDN URLs, malware scanning, or protection against unrelated external writers.

See [SECURITY.md](./SECURITY.md) for vulnerability reporting and known security considerations.

## Performance

The package avoids unnecessary media work through:

- Browser preparation of supported uploads.
- Native Sanity asset storage and deduplication.
- On-demand Sanity CDN image transformations.
- Configurable relationship population.
- Asynchronous video dispatch.
- Independent video and poster loading.
- Post-commit remote cleanup.

Actual delivery behavior depends on asset sizes, responsive layout, loading priority, browser capabilities, and upstream platform behavior.

The package does not guarantee zero bundle overhead, improved Web Vitals, or reduced bandwidth for every application.

See [PERFORMANCE.md](./PERFORMANCE.md) for recorded measurements, methodology, and limitations.

## Compatibility

The package is ESM-only.

| Dependency                 | Declared range                         | Requirement                                                        |
| -------------------------- | -------------------------------------- | ------------------------------------------------------------------ |
| Node.js                    | `^22.23.5`, `^24.22.3`, or `>=26.13.1` | Server and package tooling                                         |
| `payload`                  | `>=3.94.1 <4`                          | Required                                                           |
| `@payloadcms/ui`           | `>=3.94.1 <4`                          | Required                                                           |
| `@payloadcms/translations` | `>=3.94.1 <4`                          | Required                                                           |
| `@sanity/client`           | `>=6 <9`                               | Required                                                           |
| `react`                    | `^19.3.1`                              | Required                                                           |
| `react-dom`                | `^19.3.1`                              | Required                                                           |
| `@payloadcms/db-postgres`  | Compatible with installed Payload      | Required for supported cleanup and external transport coordination |
| `next`                     | `>=16.4.5 <17`                         | Optional Next.js integration                                       |
| `next-video`               | `>=2.8.0 <3`                           | Optional video integration                                         |
| `player.style`             | `>=0.3.0 <1`                           | Optional video-player integration                                  |

Declared dependency ranges do not establish that every possible dependency combination has been tested.

Browser media processing requires compatible APIs and codecs.

The native Admin video preview does not require the optional video-player dependencies.

Storage-only and framework-neutral consumers do not require Next.js.

## Examples

The repository includes:

- A Payload Admin sandbox.
- A Next.js frontend consumer.
- An optional Cloudflare upload Worker.

See the [repository examples](https://github.com/klnap/payload-storage-sanity/tree/main/examples) for local setup.

Native platform documentation:

- [Payload](https://payloadcms.com/docs)
- [Sanity Content Lake assets](https://www.sanity.io/docs/content-lake/assets)
- [Sanity image URLs](https://www.sanity.io/docs/apis-and-sdks/image-urls)
- [Next.js Image](https://nextjs.org/docs/app/api-reference/components/image)
- [next-video](https://next-video.dev/docs)

## License

MIT. See [LICENSE](./LICENSE).
