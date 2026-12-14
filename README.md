# @klnap/payload-storage-sanity

Store images, video, audio and documents in Sanity Content Lake from Payload CMS. Payload manages access, editorial metadata, relationships, drafts and versions. Sanity stores the files and serves them through its CDN. Sanity Studio is optional.

Payload Admin includes a gallery, relationship previews, localized fields, reference inspection, image and video cropping, focal points and video posters. Frontends can use the framework-neutral asset helpers or the Next.js image and video components.

> **Pre-1.0 software**
>
> This package is under active development. Its API and data model may change before version 1.0.0 without backward compatibility. Pin an exact version in production and review the [changelog](./CHANGELOG.md) and required database schema changes before upgrading.

![Payload media gallery with image, video, audio and file records](./docs/assets/media-gallery.png)

## Choose your architecture

| Configuration      | Responsibility                                    | Default                    |
| ------------------ | ------------------------------------------------- | -------------------------- |
| `processing`       | **Where** image and video transformations run     | `browser`                  |
| `optimization`     | **What** automatic transformations are attempted  | Enabled in full mode       |
| `upload.transport` | **How** supported Admin upload bytes reach Sanity | Internal (through Payload) |

Start with the internal transport and browser processing. Choose [server processing](#server-processing) for native codecs or [external uploads](#external-transport-optional) to keep large upload bodies out of Payload requests. The [processing and transport matrix](#combining-processing-and-transport) shows all four paths.

## Installation

```bash
bun add --exact @klnap/payload-storage-sanity
# or
npm install --save-exact @klnap/payload-storage-sanity
```

Install in an existing Payload application with the [required peers](#compatibility), including `@sanity/client`. PostgreSQL is required for automatic remote cleanup, external uploads and server processing. For browser processing with internal uploads on another adapter, set `deleteSanityAssets: false`.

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

> **Asset ownership:** Automatic Sanity asset cleanup is enabled by default. It requires PostgreSQL, a dedicated dataset, and coordinated writers. Independent databases must not share a dataset with cleanup enabled, even if they are copies of one another. Set `deleteSanityAssets: false` when assets are shared with unrelated applications or their ownership cannot be established.

> **Public delivery:** Direct Sanity Content Lake asset URLs are public to anyone who knows the URL. Payload permissions do not make these URLs private. Do not use this storage model for confidential files requiring authenticated delivery.

### Editing stored media

Allow the exact Admin origin in the [Sanity project CORS settings](https://www.sanity.io/manage). For example, `http://127.0.0.1:4700` and `http://localhost:4700` are distinct origins. Reading public originals for browser crops uses requests without credentials. A thumbnail can load even when the browser blocks the source read on Save. Check the original URL with the Admin origin and verify that the response allows that origin. Video seeking may also require range requests. Configure equivalent access on any custom CDN.

### Upgrading from 0.5.0

The default image long edge changes from 4096 to 3840 pixels. Set `optimization.image.maxLongEdge` to 4096 to keep the previous target for new uploads.

Existing external-transport installations need a PostgreSQL migration even with browser processing. The hidden `sanity-upload-sessions` collection adds a `processing` kind, an index on `assetId`, and indexed `processingSourceAssetId` and `processingPosterAssetId` fields. Enabling server processing also requires this collection. Back up the database, generate and review the Payload migration, and apply it before deploying compatible writers together.

Use the plugin option fragments below inside `sanityStorage()` with your project, dataset and credentials. Import from `@klnap/payload-storage-sanity/server` whenever either engine runs on the server.

## Media processing

### Processing modes

|                            | `browser` (default)                      | `server` (opt-in)                                                    |
| -------------------------- | ---------------------------------------- | -------------------------------------------------------------------- |
| Execution                  | Editor's browser                         | Same Node.js application as Payload                                  |
| Image engine               | Browser Image APIs and Canvas            | Sharp                                                                |
| Video engine               | Mediabunny and WebCodecs                 | FFmpeg and ffprobe                                                   |
| CPU and memory             | Editor's device                          | Payload host                                                         |
| Native engine provisioning | None required by the plugin              | Sharp for server images; FFmpeg/ffprobe for server video             |
| Input capabilities         | Browser APIs, codecs and resource limits | Installed native build, supported formats and server resource limits |
| Portable workerd host      | Supported with portable entrypoint       | Not supported                                                        |
| Plugin entrypoint          | Root (or `/server` on Node.js)           | `/server`                                                            |

#### Browser processing

For a new upload the browser prepares supported files before transfer. Editing a stored asset can require downloading it again. See [Editing stored media](#editing-stored-media). Browser capabilities, memory and codecs determine which operations succeed. Keep authorization and validation on the server.

Use the root entrypoint and omit `processing` to select this mode for both images and videos:

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'

sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: 'media',
  token: process.env.SANITY_API_TOKEN!,
  processing: 'browser', // Optional; this is the default.
})
```

#### Server processing

Server processing runs the final transformations on the Payload host. The plugin's native processing endpoint receives a bounded local upload or a verified reference to a Sanity asset. Sharp prepares images; FFmpeg processes video and extracts posters, and ffprobe verifies media information. Validated output is staged and attached through Payload's ordinary Save or Publish lifecycle.

Budget temporary disk space, CPU, memory and request time on the Payload host. Interactive previews, playback and seeking still depend on the browser.

Import the plugin from `/server` whenever either image or video processing uses the server:

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity/server'

sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: 'media',
  token: process.env.SANITY_API_TOKEN!,
  processing: 'server',
})
```

Server processing requires PostgreSQL and the current upload-session schema. A host running on workerd must use the portable root and browser processing. A Node.js host can still use the optional Cloudflare upload Worker to transfer bytes to Sanity independently of its processing mode.

#### Mixed processing configuration

The `processing` option accepts a mode string for both categories or an object with `default`, `image`, and `video` overrides. For example, use the native image engine while keeping video preparation in the browser:

```ts
processing: {
  image: 'server',
  video: 'browser',
},
```

Or default to server processing but override images:

```ts
processing: {
  default: 'server',
  image: 'browser',
},
```

| `processing`                  | Images  | Videos and posters | Required native processing engines |
| ----------------------------- | ------- | ------------------ | ---------------------------------- |
| Omitted, `{}`, or `'browser'` | Browser | Browser            | None                               |
| `{ image: 'server' }`         | Server  | Browser            | Sharp                              |
| `{ video: 'server' }`         | Browser | Server             | FFmpeg/ffprobe                     |
| `'server'`                    | Server  | Server             | Sharp and FFmpeg/ffprobe           |

Media-specific overrides take precedence over `default`, which falls back to `browser` when omitted. Poster preparation follows the video mode. Focal point changes are metadata-only, regardless of the selected engine. Audio and generic files are not transformed by the image and video preparation pipeline. There is no automatic browser-to-server failover.

#### Saving edits

[Apply Changes](#image-and-video-editing) updates the preview. Save runs the configured engine. Disabling automatic optimization still allows explicit edits.

### Native engine installation

In full mode with managed collections, startup verifies the engines selected for server processing. The transport choice adds no engine requirements.

For server images, install Sharp in the Payload application's runtime dependencies:

```sh
bun add --exact sharp@0.35.5
# or
npm install --save-exact sharp@0.35.5
```

Sharp must have a native build for the host OS, architecture, and C library. The plugin uses its own Sharp integration without setting or replacing `payload.config.sharp`. On managed server-image collections, remove Payload image sizes, resize, format, trim, constructor, and metadata options that would duplicate processing. Other collections can keep the host's Sharp configuration.

For server video, install matching FFmpeg and ffprobe executables with the seekable `fd` protocol, `libx264`, AAC, MJPEG and the scale filter’s `reset_sar` option. Check the installed build’s capabilities. Video-only processing requires no Sharp.

On POSIX the plugin searches `/usr/bin`, then absolute `PATH` directories owned by root or the application user with no group or other write access. Both tools must be in the same directory. To override discovery, set `PAYLOAD_SANITY_FFMPEG_DIR` to an administrator-controlled absolute directory. This is required on Windows. An invalid override stops startup.

### Vercel deployment

Include both executables and their shared libraries in the deployed Node.js function. Set `PAYLOAD_SANITY_FFMPEG_DIR` to the deployed binary directory and verify executable permissions. Check [Next.js output tracing](https://nextjs.org/docs/app/api-reference/config/next-config-js/output), binary licensing and the [function limits](https://vercel.com/docs/functions/limitations) for your deployment. Check package size and request-body limits separately. An external transport can move the upload body off the function, while server processing still needs the native binaries and execution time. See [local footprint measurements](./PERFORMANCE.md#vercel-deployment-footprint).

### Default settings

| Setting                  | Default                              |
| ------------------------ | ------------------------------------ |
| Image maximum long edge  | 3840 px                              |
| JPEG and WebP encoding   | Canvas 0.92 or Sharp encoder default |
| Video maximum long edge  | 1920 px                              |
| Video maximum short edge | 1080 px                              |
| Video maximum frame rate | 60 fps                               |
| Video bitrate            | Adaptive                             |
| Video audio              | Retained                             |

Configure preparation directly:

```ts
optimization: {
  image: {
    maxLongEdge: 3200,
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

Images that meet the configured long edge retain their original bytes. When the selected engine resizes a supported image, it preserves displayed orientation, aspect ratio and applicable transparency. A transformation may normalize colors to sRGB and omit technical metadata. ICC and other descriptive metadata alone do not prevent resizing.

Automatic preparation is best-effort. If the selected engine lacks a required capability or cannot safely complete the operation, the original may be accepted within the effective upload limit and content checks. The dimension target does not guarantee a particular byte size.

An explicit physical crop is a requested edit, so the Admin reports a preparation failure instead of silently uploading the uncropped original.

When supported, crop and resize operations can be combined into one encode.

Canvas defaults to 0.92 for JPEG and WebP. Sharp uses its encoder defaults. Override either with an integer `optimization.image.quality` from 1 to 100. PNG remains lossless. Lossy encoding can change pixel values and produce a larger file.

Use Sanity Image CDN and the consumer's `srcset` and `sizes` to choose responsive delivery dimensions, quality and supported output formats. Those delivery parameters leave the stored source unchanged.

| Image processing | Source limit | Input pixels                                     | Output limit      |
| ---------------- | ------------ | ------------------------------------------------ | ----------------- |
| Browser          | 50 MiB       | 64 million                                       | 100,000,000 bytes |
| Server           | 32 MiB       | 60 million for JPEG, 25 million for PNG and WebP | 32 MiB            |

Lower application, transport and host limits still apply. Allow memory for decoded pixels and encoding. HEIC, RAW and ProRAW are outside this pipeline.

### Video preparation

An original video can be stored when it meets collection, validation, size, and transport requirements. Storage does not require the browser to play or encode the video.

Automatic video optimization is best-effort. The Admin keeps compliant files, can remux compatible tracks without re-encoding, and uses H.264 in MP4 and AAC when safe encoding is needed. The default geometry fits 1920 × 1080 in landscape and 1080 × 1920 in portrait, with proportionate dimensions for other aspect ratios, no enlargement and a 60 fps ceiling. Adaptive bitrate guides an encode that is already needed. A high source bitrate alone does not trigger a default encode. An explicit `optimization.video.bitrate` override can still request bitrate reduction. It retains an acceptable original when optional preparation is unsupported, exceeds its resource budget, or produces an invalid output. A selected poster can be kept with its original video rather than rebinding it during optional optimization.

Native playback depends on the browser and source. Selecting a poster uses a decoded frame and does not encode the video. Focal changes only update metadata. Neither operation requires normalizing the container or checking unrelated tracks for conversion.

Physical cropping requires a supported decoder and encoder. The editor checks the crop, color, track inventory, and output before applying it. If the crop fails, the original and saved metadata remain available. A crop can omit a verified timecode track linked to the source video, with a notification. Unknown tracks, captions, and additional video streams are protected from silent removal.

The explicit `removeAudio` policy requires verification that the result has no audio. The processor tries to copy the video without re-encoding when only audio removal is required. If it cannot meet the policy safely, it stops instead of uploading an original that may have audio.

Browser preparation uses Mediabunny and WebCodecs. Support depends on the input container and tracks, codecs, color and rotation metadata, resource limits, and successful range reads for remote sources. Preparation and upload progress use the shared Payload toast lifecycle; unsupported operations and errors are reported through that workflow.

Server video processing uses FFmpeg and verifies the result with ffprobe. The processor inspects supported MP4, MOV, WebM, and Matroska sources. Available codecs depend on the installed build. It may preserve the original or reject an explicit operation when stream, timing, display, or color information cannot be preserved. Native browser playback remains independent of server decoding. Seeking in the video editor currently uses browser playback, including in server mode.

Server video accepts up to 100 MiB, 9 million pixels and 120 seconds of footage, subject to a frame processing budget. Neither engine provides adaptive streaming.

### Native processing and persistence

The Payload host runs up to two native operations per process using temporary files and a 90-second processing deadline. Sharp also sets a 25-second timeout per pipeline. Provide writable temporary storage and allow time for transfer and persistence.

The server stages validated output in Sanity. Save or Publish rechecks authorization and the source before attaching the result. Cancelled or expired results cannot be finalized. Cancellation from another instance can revoke the operation while the original process finishes.

Processing sessions protect referenced assets for five minutes. After a successful save, a newly created external source replaced by the processed result enters the cleanup outbox. Earlier deduplicated sources are retained. Run [cleanup reconciliation](#cleanup-reconciliation) after the protection period. Abandoned uploads can remain in Sanity, and expired sessions require separate housekeeping.

Automatic preparation applies to Admin submissions. REST and Local API callers supply their own upload bytes.

Host collections that use native Payload image transformations still need their own Payload Sharp configuration.

On supported PostgreSQL transaction paths, physical API crops of existing JPEG, PNG, and WebP assets can use bounded Sanity CDN transformations without host Sharp.

Unsupported byte transformations are rejected rather than silently ignored.

## Upload transports

Transport selection applies to supported Admin uploads. REST and Local API callers supply their own bytes.

### Internal transport (default)

```text
Browser -- file bytes --> Payload -- file bytes --> Sanity
```

With browser processing, the editor's browser prepares the file when necessary and sends the resulting file through Payload. With server processing, Payload receives the source bytes and performs the required native transformations before storing the validated result in Sanity.

Omit `upload.transport` for this path. The file must fit all request-body limits, including those of the reverse proxy and hosting platform.

### External transport (optional)

```text
Browser -- ticket request ---------------------> Payload
Browser -- signed ticket + file --> Upload endpoint --> Sanity
Browser -- signed receipt + save data ---------> Payload
```

An external upload endpoint (such as the provided Cloudflare Worker) receives the authorized file bytes from the browser and streams them to Sanity. The Payload application authorizes the operation, verifies the returned receipt and finalizes the media document. This avoids routing the main browser upload body through the Payload application request; it does not remove the need for Payload API requests or server-side validation.

Set Payload’s top-level `serverURL` to the Admin’s public HTTPS origin, for example `https://cms.example.com`. Use loopback HTTP only for local development. External uploads require full mode, a managed upload collection, PostgreSQL and the [upload-session schema](#upgrading-from-050). Use `onDeleted: 'mark'` for an active sync webhook. The endpoint must support the configured origin, protocol and byte limits.

### Combining processing and transport

These are independent configuration choices. For a new Admin upload requiring preparation:

| Processing | Transport | Main file path                                                                  | Typical use                                                                       |
| ---------- | --------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Browser    | Internal  | Browser prepares → Payload → Sanity                                             | Simple deployment with sufficient request-body capacity                           |
| Browser    | External  | Browser prepares → Worker/endpoint → Sanity                                     | Serverless host with constrained upload requests; no native video engine required |
| Server     | Internal  | Browser source → Payload prepares → Sanity                                      | Node.js host with native engines and sufficient upload capacity                   |
| Server     | External  | Browser source → Worker/endpoint → Sanity → Payload reads and prepares → Sanity | Node.js host with native engines but constrained request-body capacity            |

For an external upload with server processing, Payload verifies the signed evidence and reads the staged original from Sanity. Allow for the extra transfer and storage. Editing an existing asset can reuse its stored source.

### Cloudflare Worker

Initialize the Worker project from an application with the package installed:

```bash
bunx payload-storage-sanity init cloudflare-worker
# or
npm exec -- payload-storage-sanity init cloudflare-worker
```

The CLI creates a Worker project under `workers/payload-sanity-storage` by default.

Generate a random shared secret of at least 32 UTF-8 bytes and configure it in both Payload and the Worker. Provide the generated value for `SANITY_UPLOAD_SECRET` in Payload’s server environment.

```dotenv
SANITY_UPLOAD_WORKER_URL=https://your-worker.example.com
SANITY_UPLOAD_SECRET=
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

The example above uses the default browser processing mode. To use the same transport with server processing, import `sanityStorage` from `@klnap/payload-storage-sanity/server`, configure `processing` as needed, and provision the corresponding native engines. The `upload.transport` configuration stays the same.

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

Signed claims bind each upload to its project and dataset. Payload and the Worker can use separate Sanity tokens. Keep both tokens and the shared secret server-side, use HTTPS in production and provision separate secrets per environment.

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

Initialization generates the Worker entrypoint, Wrangler configuration, package manifest, local secret example, ignored-file configuration, and setup documentation. New generated projects pin Wrangler 4.171.0 in this release.

It can create a private `.dev.vars` file with a generated signing secret.

Use `--no-local-secrets` when credentials are managed elsewhere.

Re-running initialization preserves existing secret configuration.

Deployment uses the generated project's deployment workflow and existing Wrangler authentication.

The default deployment secret file is `.env.deploy`, or `.env.deploy.<environment>` for an explicitly selected environment.

Use `--secrets-file` for an alternative secret file or `--secrets-from-env` for secrets supplied by a CI runner or secret manager.

These two options are mutually exclusive.

Follow the generated Worker's setup instructions for deployment and environment configuration.

### Worker upload limits

The Cloudflare factory defaults to 50 MiB and accepts a positive integer up to 100,000,000 bytes. Posters are also capped at 10 MiB. The lowest applicable application, Worker, hosting or Sanity limit wins.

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

Payload issues five-minute tickets. The protocol accepts lifetimes up to ten minutes and allows a fifteen-minute completion grace period. Durable claims protect against replay. Payload commits the finalization record with the media mutation, so retrying a finalized operation returns the committed result.

An interrupted transfer can leave an unclaimed asset in Sanity. Avoid switching transports after an ambiguous failure. See [upload-session migration requirements](#upgrading-from-050).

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

An explicit map selects only the listed, enabled collections. An empty map selects none. Every slug must exist, including excluded entries. Enabled collections must support uploads and have endpoints enabled.

Full storage mode does not overwrite an existing storage adapter.

### Storage modes

| Mode          | Behavior                                                                 |
| ------------- | ------------------------------------------------------------------------ |
| `full`        | Register the Sanity adapter and supported media-management functionality |
| `fields-only` | Register supported Sanity metadata fields without the storage adapter    |
| `off`         | Skip storage-adapter and metadata-field registration                     |

The default is `full`. Automatic preparation and external uploads require full mode. The server processing endpoints are registered only in full mode with at least one managed upload collection.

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

The enhanced gallery supports media-type filters, pagination, selection, bulk actions, and media-specific previews. The justified layout bounds extreme tile aspect ratios while keeping the media fully visible.

Media details and single upload fields display the full image or video on the Admin background between two horizontal rules. Gallery thumbnails can use a blurred copy of the image or poster to fill unused space.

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

Preview availability depends on the file type, browser and response headers. The crop canvas keeps a neutral background.

The plugin adds an editorial title input by default when the collection does not already define a title field. Payload uses `title` for the document heading when the field exists, unless the collection sets `admin.useAsTitle`.

### Image and video editing

The editor supports:

- Physical image cropping.
- Physical video cropping for supported sources.
- Visual focal point editing.
- Video poster frame selection and replacement.
- Media preparation in the configured browser or server mode.

Physical cropping changes the stored media bytes. Saving the edited document can create a replacement Sanity asset.

Focal point editing changes presentation metadata without replacing the underlying media file.

Frontend components do not repeat a physical crop already applied in Payload Admin.

Opening the editor can decode previews. **Apply Changes** updates the pending form edits and preview. **Save** runs required transformations, transfers files and persists the document. Payload reports **Processing** and **Uploading** only for stages that run, followed by the submission result. Focal-only edits skip preparation.

An obsolete asset remains protected while it is referenced by supported current records, drafts, or historical versions. See [Asset lifecycle](#asset-lifecycle).

Physical cropping is not secure redaction. Previously stored assets, historical references, backups, known URLs, and CDN caches may remain accessible.

### Video posters

A poster is a technical image associated with its owning video document, not a separate selectable Payload media record.

The editor selects a frame from the actual video and persists the confirmed poster with the media record.

Video and poster presentation share the root focal point.

Poster images use Sanity's native image asset pipeline and can therefore benefit from responsive CDN transformations.

Poster-only, focal-only, and editorial changes do not themselves require re-encoding the video.

For frame capture and canvas access, follow [Editing stored media](#editing-stored-media).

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

For `localizedFields`, configure Payload’s top-level `localization` with at least one locale object, for example `{ locales: [{ code: 'en', label: 'English' }], defaultLocale: 'en' }`. The plugin reads each object’s `code` when generating field groups. String-only locale entries are ignored. Without recognized locales, the default `alt` is a single text field and additional localized fields cause a configuration error.

In the plugin options, select the collections and fields to localize.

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

The exported `LocalizedMediaFields` Admin component renders locale groups in the initial document HTML.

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

Single-media fields use native upload cards. Multi-file fields show a justified gallery. Click the space around the thumbnails to choose existing media, drop files onto the gallery to upload them, or drag thumbnails to reorder them. Keyboard users can tab to the native upload and selection buttons.

### Media references

The reference view displays supported Payload content relationships to the media record.

Displayed references respect the current user's access.

Reference-aware deletion protection separately checks references according to the asset lifecycle contract. The visible reference list is not proof that no other references exist.

### Sanity usage

The Admin usage drawer displays available Sanity project storage and bandwidth information.

By default the drawer requires Admin access and an unrestricted read grant on at least one managed collection. A document-level filter alone does not grant access to project metrics.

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
  exclude: ['sanity.asset.metadata.palette'],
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

With automatic cleanup enabled, replacing, cropping or removing an asset records cleanup of its predecessor in the Payload transaction.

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

The endpoint processes up to 100 eligible outbox records sequentially. The server selects the records. The response includes `attempted`, `deleted`, `retained`, `failed` and `remaining`. Authorization uses `sync.access` when configured and the default Admin policy otherwise.

Schedule retries in your application if needed. The plugin provides no automatic retry schedule or backoff.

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

Enabling synchronization requires both the server-side Sanity token and `sync.webhook.secret`, including when you only intend to run reconciliation.

### Webhook

With Payload's default API prefix, configure the corresponding Sanity webhook to send supported signed asset events to:

```text
POST /api/sanity-storage/sync/webhook
```

The integration verifies the Sanity webhook signature.

Webhook and reconciliation each target one collection. Both default to the first managed collection. Set `sync.webhook.collection` and `sync.reconcile.collection` explicitly when managing multiple collections. The webhook accepts up to 256 KiB by default. Set `sync.webhook.maxBodySizeBytes` to a positive integer to change the raw request limit. Larger bodies receive HTTP 413 before signature verification.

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

By default, reconciliation requires a signed-in user from the Admin auth collection and rejects service principals. Set `sync.access` to customize this policy. The synchronization operations still enforce collection access.

Synchronization reconciliation is distinct from cleanup outbox reconciliation. It does not replace transaction-aware remote deletion safeguards.

All plugin-owned Payload endpoints are mounted under `/sanity-storage` within the application's configured Payload API prefix.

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

| Option                     | Default                  | Description                             |
| -------------------------- | ------------------------ | --------------------------------------- |
| `enabled`                  | `false`                  | Enable synchronization                  |
| `webhook`                  | Required with sync       | Configure signed webhook handling       |
| `webhook.secret`           | Required with sync       | Private verification secret             |
| `webhook.collection`       | First managed collection | Restrict webhook collection             |
| `webhook.maxBodySizeBytes` | 262144                   | Maximum raw request size in bytes       |
| `reconcile`                | Enabled with sync        | Reconciliation settings or `false`      |
| `reconcile.collection`     | First managed collection | Restrict reconciliation collection      |
| `onDeleted`                | `mark`                   | Mark or delete matching Payload records |
| `access`                   | Default Admin policy     | Custom reconciliation authorization     |

### Preparation options

| Option                            | Default                             |
| --------------------------------- | ----------------------------------- |
| `optimization.image`              | Enabled in full mode                |
| `optimization.image.maxLongEdge`  | 3840                                |
| `optimization.image.quality`      | Optional override for JPEG and WebP |
| `optimization.video`              | Enabled in full mode                |
| `optimization.video.maxLongEdge`  | 1920                                |
| `optimization.video.maxShortEdge` | 1080                                |
| `optimization.video.maxFrameRate` | 60                                  |
| `optimization.video.bitrate`      | Adaptive                            |
| `optimization.video.removeAudio`  | `false`                             |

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

- `LocalizedMediaFields`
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

See [PERFORMANCE.md](./PERFORMANCE.md) for measurements, methodology and limitations.

## Compatibility

The package is ESM-only.

| Dependency                 | Declared range                         | Requirement                                                  |
| -------------------------- | -------------------------------------- | ------------------------------------------------------------ |
| Node.js                    | `^22.23.5`, `^24.22.3`, or `>=26.13.1` | Server and package tooling                                   |
| `payload`                  | `>=3.94.1 <4`                          | Required                                                     |
| `@payloadcms/ui`           | `>=3.94.1 <4`                          | Required                                                     |
| `@payloadcms/translations` | `>=3.94.1 <4`                          | Required                                                     |
| `@sanity/client`           | `>=6 <9`                               | Required                                                     |
| `react`                    | `^19.3.1`                              | Required                                                     |
| `react-dom`                | `^19.3.1`                              | Required                                                     |
| `@payloadcms/db-postgres`  | Compatible with installed Payload      | Required for cleanup, external uploads and server processing |
| `next`                     | `>=16.4.5 <17`                         | Optional Next.js integration                                 |
| `next-video`               | `>=2.8.0 <3`                           | Optional video integration                                   |
| `player.style`             | `>=0.3.0 <1`                           | Optional video-player integration                            |
| `sharp`                    | `^0.35.5`                              | Required for server image processing only by this plugin     |

Declared dependency ranges do not establish that every possible dependency combination has been tested.

Browser media processing requires compatible APIs and codecs. Server video requires a supported administrator-provisioned FFmpeg/ffprobe pair. See [Native engine installation](#native-engine-installation).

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
