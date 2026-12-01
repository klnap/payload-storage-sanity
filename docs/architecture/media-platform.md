# Media platform architecture

Historical design specification for the media-platform initiative. For current
integration behavior, see [architecture and asset lifecycle](../asset-lifecycle.md)
and [configuration](../configuration.md).

## Implementation order

Implement backend and storage capabilities before enhanced admin UI. Preserve
the existing admin interface and its functionality until the final UI phase.
Minimal UI integration needed to validate an upload transport is in scope.

1. Media classification and configurable Sanity folders.
2. Transport-independent upload lifecycle architecture.
3. Internal, Cloudflare, and custom upload transports.
4. Cloudflare Worker implementation and CLI scaffolding.
5. Video media model and metadata.
6. Poster ownership, persistence, shared focal point, and safe cleanup.
7. Drafts, versions, references, and lifecycle integration.
8. Frontend consumers and public API.
9. Backend security review and integration verification.
10. Enhanced Media Management UI, including gallery, media details, video
    previews and player, poster selection, and focal-point editing.
11. Documentation and release readiness.

Do not let gallery layout, sidebar animation, preview spacing, media type icons,
hover previews, or individual media views block storage architecture work.
These UI items remain in scope for phase 10, not removed from the initiative.

## Goals

- Make Sanity storage the primary product: Payload owns media records and
  editorial workflows; Sanity owns binary assets and CDN delivery.
- Add one coherent Enhanced Media Management experience for images, video,
  audio, and files.
- Keep consumers as an additional capability in the same package.
- Keep internal Sanity upload as the zero-configuration default. Optional
  transports move bytes only; the package owns authorization and persistence.
- Preserve existing asset identities and editorial data. Configuration changes
  never silently move or delete existing assets.

## Non-goals

- Replacing Payload collections, relationships, access control, drafts, or
  versions.
- Replacing Sanity asset storage or CDN delivery.
- Making Cloudflare a required service or a storage/CDN provider.
- Adding transcoding, adaptive streaming, a general asset garbage collector,
  a queue, R2, or another mandatory infrastructure service.
- Making Sanity CDN URLs private. Payload access control does not revoke a
  known Sanity URL.
- Automatically reorganizing existing assets or changing their project,
  dataset, URL, or identity.

## Asset module layout

- `src/assets` contains the asset document shape, delivery and projection rules,
  sync status, and the decision about whether an edit requires new bytes.
  These modules can run without Payload. Collection slugs supply routing and
  storage context independently of the `Asset` type.
- `src/payload` selects and configures upload collections. It owns fields, hooks,
  access, endpoints, storage integration, transactions, and the orchestration of
  upload, reference protection, and reconciliation.
- `src/sanity` handles the provider client, asset metadata, folders, and CDN access.
  `src/transports` contains the external upload protocol and Cloudflare Worker.
- `src/admin` and `src/consumers` own their respective public interfaces. Panel
  code uses the same edit and projection rules as the Payload integration.

The dependency matrix checks cross-module imports, including re-exports. Asset
rules and transport implementations cannot import Payload runtime packages.

Poster endpoints parse requests and delegate writes to `src/payload/posters`.
The document save and direct upload paths reuse the same Sanity image upload
and validation. All paths share poster persistence and source validation.
External finalization commits the update and the replay record together.

Local video poster drafts carry the full content checksum and byte count.
The browser hashes the video in chunks. The Payload adapter verifies its
actual input and reuses a matching Sanity file after a failed save when the
provider confirms its checksum, size, MIME type and name. While the editor
stays open, a crop keeps its prepared file for retry and the external
transport can resend an unexpired receipt for that same file.

The admin upload entry delegates to `upload/preview` for preview and metadata,
`upload/editor` for interactive editing, and `upload/save` for preparing files
and the native Payload form submission.

## Architecture baseline

The behavior below was verified on `main` at `65f1ca6` (`v0.3.4`, after PR #46
and PRs #22–#44). Source links point to the current module layout.

- `sanityStorage()` selects Payload upload collections, composes Payload's
  cloud-storage plugin, constructs the Sanity adapter, and installs media
  lifecycle hooks (`src/payload/plugin.ts`, `src/payload/collection/index.ts`).
- The adapter uploads images through Sanity's image pipeline and all other
  uploads through its file pipeline. It hydrates asset metadata, assigns an
  optional collection folder, maps the asset to the Payload document, and
  reports sync state (`src/payload/storage/createAdapter.ts`).
- The default logical hierarchy is rooted at `Payload/`. Folder paths use
  `media.folder` records and weak asset references. `createIfNotExists` and
  `setIfMissing` preserve existing folder identity and do not move shared,
  deduplicated assets (`src/sanity/folders/assignSanityAssetFolder.ts`).
- Payload owns the upload document. Replacement, crop, deletion, and poster
  changes queue safe Sanity cleanup in the Payload transaction; the asset
  mutation runs only after commit and only after Payload/Sanity reference
  checks. Enhanced-editor image cropping prepares a physically cropped browser
  File for the normal Payload upload lifecycle; focal-only edits update Payload
  metadata without re-uploading.
- The package provides justified, grid, and native list views, image/file
  previews, access-filtered references, deletion protection, normalization,
  and Next.js image and native video consumers.
- PR #32 added version-aware reference protection and native restoration of
  video, poster, focal, and editorial fields. Historical reference scans are
  bounded and fail closed.
- The Enhanced Media Management UI, including gallery layouts, media detail,
  video previews, and poster selection, is present on `main` (PRs #34–#40).
- The Cloudflare initializer uses the paginated Workers Scripts search API;
  external direct uploads cannot be combined with delete-on-webhook sync,
  and ordinary internal uploads avoid the deletion-only hash-lock pass (PR #46).
- Caller-supplied request context is not trusted for version-restore field
  writes or reference-protection bypasses; request-local plugin markers authorize
  only the corresponding internal operations.
- UI testing is intentionally excluded by project policy. Do not add browser/E2E,
  visual, snapshot, component-rendering, or interaction verification as a completion
  or release-readiness gate. The package unit-test command skips `.test.tsx` UI
  component suites; pure business-logic tests remain in the regular suite. CI retains
  business, integration, package, Worker, security, and CodeQL checks.

Folder defaults and the image/file upload split are migration-relevant: folder
assignments apply only to future uploads. Existing assets and explicit folder
paths remain unchanged.

## Target architecture

### Browser media processing

Physical image and video crops are prepared in the browser before the normal
Payload upload lifecycle. Image processing uses `createImageBitmap` and Canvas
for JPEG, PNG, and WebP within bounded file and decoded-pixel limits. Video
processing is dynamically isolated in a dedicated Mediabunny/WebCodecs worker.
Apply Changes prepares physical crops. Save prepares new and replacement video uploads using the
default 1920 × 1080 bounds and adaptive bitrate in full mode, or the policy configured by the developer. Explicit opt-out
keeps ordinary upload bytes. Preparation leaves existing documents alone during poster, focal-point
and metadata edits. See [video configuration](../asset-optimization.md#video).

Save also prepares newly selected JPEG, PNG and WebP images within the default 4096-pixel long edge
when their dimensions require it. The image worker shares the browser crop renderer, validates the
metadata before decoding, and combines a newly selected image's crop and resize in one encode.
Playground and production use the same defaults from the plugin configuration resolver. The admin
passes the resulting file through the normal upload and finalization lifecycle for every transport.
[Image metadata and resource limits](../asset-optimization.md#images)

The worker supports local files and trusted Sanity CDN URLs through range reads, subject
to CORS, browser codec support, and the documented source/duration/output
limits. Video crop stages the transformed video and a poster cropped from the
same confirmed frame, and remaps the shared root focal point before normal
Payload save/finalization.

This removes the plugin's Sharp deployment dependency, but does not remove
Sharp from a host application that uses it for its own processing. Native
Payload API crop/resize requests remain supported when the host configures Sharp. Without Sharp,
API crop of an existing image uses the Sanity CDN and the existing upload adapter in a Payload
PostgreSQL transaction. Bounded retrieval and re-upload let Payload validate the resulting bytes and
reuse its upload hooks. The documented Sanity Assets `/from-url` endpoint is not required. Unsupported
byte transformations are rejected. Sharp-specific collection upload options
also fail early when Sharp is not configured. Poster selection and focal edits on existing media
use their existing paths, as do source uploads when automatic preparation is disabled.

The worker writes Fast Start MP4 into bounded pages up to 100 MB in browser memory,
limits source frames to approximately 4K resolution, and refuses local source
files above 1 GiB or duration above 30 minutes. This is not a promise that every
browser can process those maxima; device and host limits can be lower. Existing
remote video processing requires successful cross-origin range requests.

The packed plugin was exercised without host Sharp in Next.js 16.4.5, OpenNext Cloudflare
1.20.19, and Wrangler 4.168.0. The local Worker used Payload 3.94.1 with PostgreSQL via a local
Hyperdrive binding and a simulated Sanity API and CDN. The fixture covers initialization,
authenticated upload and finalization, crop, replacement, metadata updates, poster association,
and reference protection. Hosted Cloudflare behavior, Hyperdrive pooling, and live Sanity
behavior were not exercised.

Keep one package and preserve the existing ownership boundary:

```text
Payload media document and lifecycle
  ├─ authorization, collection rules, drafts, versions, references
  ├─ classification, metadata, folder selection, crop, and finalization
  └─ UploadTransport: transfer bytes only
       ├─ internal Sanity transport (default)
       └─ optional Cloudflare Worker transport
            └─ Sanity Assets API → Sanity asset/CDN
```

The browser transport is an opt-in path for supported admin uploads. REST,
Local API, crop processing, and other server-side operations continue through
the internal server-side path unless separately verified. No transport error
falls back silently.

The optional Sanity deletion webhook can remove Payload rows after confirming an
asset is absent under a content-hash advisory lock. This Sanity-to-Payload sync
policy is distinct from default Payload-to-Sanity cleanup. Internal and external
transport finalization share asset hash locks; external transfers are rechecked
after acquiring their Payload transaction lock. Configuration still rejects
`upload.transport` together with an active webhook and `sync.onDeleted: 'delete'`.

Payload 3.94.1 exposes adapter `clientUploads` and signed receipts. Its cloud
storage `afterChange` hook deliberately skips `handleUpload` when a file has
`clientUploadContext`; therefore external uploads need a separate shared,
idempotent finalization seam. Payload's built-in receipt binds identity,
collection, filename, and expiry, but does not alone provide one-time replay
prevention or bind the replacement document and operation. The package must
add those checks and durable concurrency-safe finalization state.

Use a hidden Payload upload-session collection as the replay and idempotency
ledger. Payload signs the ticket with the authorized operation claims. Before
transferring bytes, the Worker asks Payload to create an immutable claim record
whose unique document ID is the session nonce. A duplicate claim returns a
bounded `in-progress` or `already-finalized` result; it never starts a second
transfer.

Finalization creates a second immutable record in the same collection, with a
different unique ID derived from the session nonce, and updates the media
document in one Payload transaction. The unique finalization record elects one
winner when requests race. A retry reads the committed record and returns its
stored result. If the transaction fails, both the finalization record and media
write roll back while the earlier claim remains; retry must reuse the same
verified transfer receipt, not claim the ticket again. A Worker crash after
Sanity accepts bytes but before a receipt is saved can leave an unfinalized
asset; a new authorized ticket may retry, and uncertain assets are retained.
Expired records can be removed lazily in bounded batches; no scheduler or queue
is required.

The finalization endpoint performs authorization explicitly because Payload
Local API operations default to access override. It starts the database
transaction and passes the same request to claim/finalization operations.
Remote Sanity uploads happen before this transaction; Payload `afterChange`
hooks must not repeat the transfer or introduce non-idempotent remote effects
inside the commit path.

Enable Cloudflare only when the configured Payload database proves unique
claims and multi-operation transactions. PostgreSQL 3.94.1 is the verified
target. Other adapters remain unsupported for this transport until their
concurrency and transaction behavior passes the same tests. Internal uploads
remain available without this constraint.

### Media model

Use one category union: `image | video | audio | file`. Keep category separate
from MIME type, browser playback support, image-transform support, and
technical role. A poster is an image with a technical role, not another media
category. Classification uses bounded trusted evidence available at each
lifecycle stage; browser MIME and filename extensions are hints, not security
validation. Unknown or unsupported files remain ordinary files when collection
policy permits them.

A video remains one Payload media document with a primary video asset, optional
technical poster asset and timestamp, available dimensions/duration, shared
focal point, editorial metadata, and normal Payload references. The poster is
not a second media document. Missing or unsupported metadata is represented as
unavailable, not fabricated.

Payload's native MIME type and dimensions remain the source of truth. Sanity file assets
may omit technical metadata, and the MIME type alone does not establish browser playback
support. Asset classification and duration are not stored in a second Payload group.

The active poster has its own Sanity image snapshot and frame timestamp under `poster`.
Existing root `focalX` and `focalY` remain the shared normalized focal point for the
video and poster. The timestamp is for the editor and is omitted from the normalized
frontend representation.

`Asset` is the one normalized consumer representation. It supports all
categories and optional video poster data. Image consumers validate image
capability internally before applying transformations. Native video consumers
use Sanity delivery and the same focal point as the poster.

### Upload transport contract

Expose a public `UploadTransport` contract and use it for the built-in
Cloudflare transport. The contract is limited to byte transfer and transport
capabilities: initialization/authorization input, transfer, progress,
cancellation, transfer errors, and a verifiable receipt. The core lifecycle
alone validates the authorized operation, Sanity target, asset result,
metadata, folder, and Payload persistence.

The internal transport remains the default and requires no extra configuration.
Cloudflare is opt-in through `upload.transport` and requires a transactional
database. Export `UploadTransport` from
the root server API, `cloudflareTransport()` from
`@klnap/payload-storage-sanity/cloudflare-transport`, and the Worker handler
from the dedicated `@klnap/payload-storage-sanity/cloudflare` entry. The Worker
entry must not import Payload, React, Next.js, Sharp, or other Node-only
runtime modules. All three paths and their declarations must pass
packed-consumer tests before being treated as supported API.

```ts
import { cloudflareTransport } from '@klnap/payload-storage-sanity/cloudflare-transport'
import { sanityStorage } from '@klnap/payload-storage-sanity'

sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  upload: {
    transport: cloudflareTransport({
      workerUrl: process.env.SANITY_UPLOAD_WORKER_URL!,
      secret: process.env.SANITY_UPLOAD_SECRET!,
    }),
  },
})
```

The Worker template imports only
`@klnap/payload-storage-sanity/cloudflare`; it does not inline the runtime.

### Upload and persistence lifecycle

1. Payload authorizes the current user, collection, create/replacement target,
   target Sanity project/dataset, media restrictions, and byte limit.
2. For external transfer, Payload issues a short-lived ticket bound to that
   operation and audience. The Worker verifies it before accepting bytes.
3. The Worker streams bounded bytes to the fixed Sanity Assets API target. It
   does not accept arbitrary upstream URLs or choose Payload business rules.
4. A signed, operation-bound receipt identifies the uploaded Sanity asset.
5. Payload verifies the receipt, rechecks authorization and target identity,
   then performs the same metadata/folder/document lifecycle as internal
   uploads without transferring the bytes through the Payload request.
6. A failed Payload write leaves an uploaded but unfinalized Sanity asset.
   Report that state; do not delete an asset that may be shared.

The exact mechanism must use Payload's supported client-upload lifecycle where
available. Replay prevention and finalization idempotency must be enforced by
the existing database architecture; no in-memory-only or eventually consistent
lookup is sufficient for a cross-process guarantee.

Protocol v1 remains supported for ordinary asset transfers. Protocol v2 adds a
signed asset role; poster tickets bind the image bytes, owning video collection
and document ID, source Sanity asset ID, and confirmed frame timestamp. The
signed receipt repeats that target binding. Poster finalization rechecks video
ownership and update access, validates image bytes, and persists through
Payload. Existing custom v1 transports keep working for ordinary uploads;
poster transfers require v2.

The Sanity Assets API accepts file bytes as the upload request body and uses
`Content-Type` for file asset MIME metadata. Cloudflare documents stream
processing as the way to avoid buffering large bodies within its 128 MB Worker
memory limit; this does not guarantee unlimited uploads. `FixedLengthStream`
sets `Content-Length` and enforces the exact byte count, so use it when the
chosen Sanity request path requires a known length. Verify the complete
`@sanity/client` request and Worker runtime path with representative files.
Vercel Edge Functions retain a 4.5 MB request-body limit; a Cloudflare browser
transport bypasses that app request for bytes, but server-side uploads remain
subject to their host runtime.

Sources: [Sanity Assets API](https://www.sanity.io/docs/http-reference/assets),
[Cloudflare Workers Streams](https://developers.cloudflare.com/workers/runtime-apis/streams/),
[Cloudflare FixedLengthStream](https://developers.cloudflare.com/workers/runtime-apis/streams/transformstream/),
[Vercel Function limits](https://vercel.com/docs/functions/limitations).

### Folder resolution

Default logical folders:

```text
Payload/
├── images/
├── videos/
│   └── _posters/
├── audio/
└── files/
```

Folders are `sanity-plugin-media` organizational metadata, not buckets,
permissions, or Media Library folders. Do not add collection/date/user
subdirectories or move existing assets.

The public configuration shape is:

```ts
sanityStorage({
  folders: {
    image: 'Assets/Images',
    video: 'Assets/Videos',
    audio: 'Assets/Audio',
    file: 'Assets/Files',
    poster: 'Assets/Internal/Posters',
  },
  collections: {
    media: {
      folder: {
        image: 'Website/Images',
        video: 'Website/Videos',
        audio: 'Website/Audio',
        file: 'Website/Files',
        poster: 'Website/Internal/Posters',
      },
    },
    documents: { folder: 'Company/Documents' },
  },
})
```

This configuration is implemented. Poster uploads pass their role through the
same folder resolver as ordinary assets; posters remain owned by their video
media document and are not separate Payload records.

`folders: false` disables folder assignment globally. A collection
`folder: false` disables assignment for that collection. A category value of
`false` disables that category. A collection string is the exact path for all
categories and is never extended with a media-type segment. Global disable
takes precedence. Otherwise a collection string takes precedence over category
paths; ordinary folder precedence is collection category, global category,
then default. A poster resolves from collection poster, global poster, then
effective video path plus `/_posters`. If video assignment is disabled and no
poster override exists, poster assignment is disabled.

Folder creation is lazy, idempotent, project/dataset scoped, parent-aware, and
safe under concurrent uploads. Deterministic bounded IDs and atomic
`createIfNotExists` mutations are implemented. Existing folder conflicts are
observable. Folder assignment failure is recoverable without re-uploading the
binary. Sanity deduplicates identical bytes; a shared asset keeps its first
folder assignment, so category configuration cannot move or independently
organize shared assets.

### Video posters and focal point

The active poster belongs to its video document. Editors seek the actual video
with native browser APIs, inspect the displayed frame, and confirm before
upload. Slider movement creates no asset; cancellation creates no remote
asset. Capture must correspond to the confirmed decoded frame or fail visibly.
Cross-origin and unsupported extraction cases report the limitation.

Poster and video share one normalized focal coordinate. Cover consumers apply
the same focal point to the poster and video; detail playback preserves the
full video composition. Focal-only edits never re-upload the video or poster.

Technical posters never appear as ordinary Payload media documents or choices.
Their context is the owning video. A dedicated `sanity-plugin-media` tag may
identify only posters whose exclusive technical ownership is proven. Studio
admins may use that plugin's `excludeTags` option to omit tagged assets from
its browser and picker; this is optional UI filtering, not access control, and
does not promise invisibility in every Sanity interface. This option is
verified in `sanity-plugin-media@6.6.6`'s
[published type declarations](https://www.npmjs.com/package/sanity-plugin-media).
Never tag or hide an ordinary or shared asset merely because it is reused as a
poster.

Obsolete posters follow the same cleanup checks as other Sanity assets. The
configured dataset must be dedicated to assets managed by the plugin because
Sanity deduplicates content and an upload response is not proof of exclusive
ownership. Payload current rows, drafts, versions, and Sanity document
references are checked. External URLs are not discoverable; set
`deleteSanityAssets: false` for shared datasets or uncertain ownership. Cleanup
requires PostgreSQL transactions and retains assets whenever its checks fail.

### Drafts, versions, references, and crop

Use Payload's native draft and version model. A document save is the commit
boundary for the active poster. Historical versions and drafts keep the assets
they reference. Recheck references and access control for every supported
operation. Existing reference-scan coverage remains explicitly bounded to
documented Payload structures.

Physical crop remains distinct from Sanity crop metadata: the active Payload
record points to a new asset containing cropped pixels. The previously stored asset and
old URL remain; this is not secure redaction or URL revocation. Focal-only
changes remain metadata-only.

### Security boundaries

- Sanity write tokens and upload secrets remain server-side.
- Tickets bind identity, collection, operation, document, project, dataset,
  restrictions, size, expiry, nonce, and audience as applicable.
- Enforce streamed byte counts, not only declared lengths. Reject replay and
  unauthorized finalization using concurrency-safe state.
- The Worker uses fixed upstream origins, explicit CORS, bounded metadata,
  timeouts, cancellation, validated upstream responses, and safe errors.
- Never trust browser-supplied asset IDs, MIME, filename, folder, URL, or
  project/dataset as authorization.
- Retain uncertain or shared assets. Folder, filename, tag, and upload success
  do not prove exclusive ownership.

### Failure semantics

Payload and Sanity do not share a transaction. Distinguish:

1. transfer not started;
2. transfer failed or outcome unknown;
3. Sanity asset uploaded but Payload document not persisted;
4. Payload document persisted but queued Sanity cleanup failed.

Retries must be idempotent for the same authorized operation. A failed
finalization must not silently initiate a second transfer. A cleanup failure
after document persistence does not roll back the successful Payload write.
Ordinary Sanity assets are never generic rollback targets.

## Public API decisions

- Keep `sanityStorage()` and the package name. Do not split product areas into
  plugins.
- Keep internal Sanity upload as the default.
- Add category-aware global `folders` and per-collection folder settings while
  preserving an explicit string folder as an exact path.
- Export the transport contract for third-party implementations. Keep the
  Worker runtime on `./cloudflare`, its Payload-side factory on
  `./cloudflare-transport`, and the frontend consumer boundary framework-safe.
- Keep `Asset` canonical. Add native video consumption without requiring
  a paid player or processing service.
- Do not add public guards or configuration switches that duplicate internal
  validation and invariants.

## Compatibility and migration

- The published package remains in `0.x`; consumer-visible API breaks require
  a Changeset and migration note.
- Existing Payload documents, Sanity IDs, folders, URLs, references, drafts,
  and versions are not rewritten.
- New default folder assignments affect future uploads only. Explicit legacy
  string paths retain their exact meaning.
- Switching project/dataset affects new uploads only. Existing IDs retain
  their original Sanity project/dataset context; the plugin does not migrate
  bytes or rewrite URLs.
- Cloudflare is optional. Without it, existing internal upload behavior
  remains available.
- Enabling Cloudflare adds a hidden Payload upload-session collection for
  replay claims and finalization. It requires database transactions and unique
  constraints; PostgreSQL is verified, while other adapters fail closed until
  tested. Managed Payload migrations must include the new collection before
  enabling the transport. Disabling the transport does not migrate or delete
  session records.
- No release, publication, or release-PR merge is part of this initiative
  without explicit authorization.

## Acceptance criteria

The tracker is authoritative for status and evidence. Completion requires:

- Existing full package checks pass, with baseline failures separated from
  regressions.
- Folder precedence and disabling pass table-driven tests; concurrent folder
  creation produces one legitimate tree and does not move shared assets.
- One classifier covers server/admin/consumer behavior without claiming
  playback support from MIME alone.
- Internal uploads remain unchanged for existing supported paths.
- Cloudflare and custom transports use one public contract; authorization,
  replay, byte limits, receipts, finalization, and failures have executable
  regression coverage.
- Worker streaming is proven in the supported runtime with bounded memory and
  packed-artifact Wrangler bundling.
- Video posters are captured from the confirmed frame, stay within the video
  document, share focal coordinates, and are not independently selectable.
- Technical posters stay out of Payload selection surfaces; optional Sanity
  tag exclusion filters only proven-exclusive posters. Obsolete owned assets
  now use the transactional cleanup outbox and are deleted only after current,
  historical, Payload-content, and Sanity references are checked.
- Admin UI features are implemented in source. UI rendering, visual behavior,
  layout, themes, and interactions are intentionally not tested by project
  policy and are not release-readiness blockers.
- Crop, references, access control, drafts, versions, custom CDN, normalization,
  and existing consumer exports pass regression tests.
- Packed consumers install from the actual tarball, including Worker and
  independently authored transport fixtures.
- Documentation claims match shipped source and verification. No npm release
  is created or published.

## Decision log

| Decision | Alternative | Reason and verification measure |
| --- | --- | --- |
| Keep Payload as the only media-document authority. | Create plugin-owned video/poster documents. | Avoids duplicate editorial/access/version models; verify one Payload document per video and native relationship behavior. |
| Keep Sanity as byte storage and CDN; Cloudflare only transfers bytes. | Store in R2/Stream or serve through Worker. | Meets product boundary without a second mandatory storage/CDN; verify resulting asset ID and URL remain Sanity-owned. |
| Use one category classifier and separate capabilities/roles. | Infer category independently in each UI and transport. | Prevents inconsistent file behavior; table-driven tests must cover supported, ambiguous, and unknown formats. |
| Keep poster inside video media representation and clean up only verified, unreferenced assets after commit. | Ordinary image document or eager cleanup during the Payload transaction. | Avoids selectable orphan posters and unsafe deletion; verify drafts, versions, deduplication, shared references, retries, and concurrent replacement. |
| Reuse Payload's supported `clientUploads` hook, a private Payload session/claim collection, and a shared finalization transaction. | Proxy large browser bodies through Payload/Vercel, assume `handleUpload` runs for client uploads, or use an in-memory replay cache. | The installed Payload 3.94.1 hook skips `handleUpload` for `clientUploadContext`; its DB API exposes transactions and unique fields. Verify atomic claims, rollback, idempotent retries, Worker streaming, and packed clients. |
| Keep the package single and split only runtime entry points. | Separate packages or broad root exports. | Preserves product coherence and Worker/framework boundaries; verify package export map and packed runtime dependency graphs. |
| Preserve existing assets and exact explicit string folders. | Backfill or move assets when defaults change. | Prevents silent data mutation; verify no existing asset patch occurs during configuration changes. |
