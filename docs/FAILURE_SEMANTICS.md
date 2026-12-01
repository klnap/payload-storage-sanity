# Failure semantics and asset lifecycle

This plugin coordinates Payload writes with Sanity Asset API requests. They are separate systems; no transaction spans both services.

## Uploads and Payload persistence

The plugin calls Sanity's Content Lake Asset API through `@sanity/client` (`client.assets.upload('image', ...)` for images and `client.assets.upload('file', ...)` for other files). Payload stores the asset reference and media document. The asset upload can succeed before Payload persistence fails, leaving an unreferenced Sanity asset.

Replacing a file uploads the replacement. Cropping also uploads new cropped bytes and replaces the Payload row's `sanity.asset` reference. After the Payload commit, the previous Sanity asset is eligible for cleanup if no Payload media row/version or Sanity document references it. This does not guarantee immediate secure redaction: Sanity CDN caches can temporarily serve deleted URLs, and copies outside the configured dataset are not discoverable. A new Sanity upload can also remain unreferenced if the Payload save later rolls back.

Image crop is staged in the browser or, for supported API updates, prepared on the server before the
Payload document is saved. Browser decoding/encoding limits, unsupported formats, cancellation, or
remote CDN fetch failures leave the previous file selected. Cancellation aborts an active CDN fetch and
prevents staged form changes; an in-flight browser decode or Canvas encode cannot be interrupted and
may finish before its decoded resources are released. Video crop similarly processes into a temporary
MP4 and stages it together with a poster cut from the same confirmed timestamp; neither form value
changes until both outputs pass local validation. A canceled or failed worker job does not submit partial
media. The subsequent video and poster uploads are still separate remote operations: Sanity writes and
Payload database commits do not form a distributed transaction, so failed finalization may leave
unreferenced Sanity assets. Cleanup only considers assets that pass the ownership and reference checks below.

On Sharp-free PostgreSQL hosts, an API crop of an existing Sanity image uses the documented
[Sanity CDN rectangle transformation](https://www.sanity.io/docs/content-lake/image-urls).
The plugin authorizes the update and locks the media row before resolving its current asset. It
fetches the cropped bytes from the canonical Sanity CDN with redirects disabled and a 15-second
deadline. The ordinary upload path checks file restrictions and dimensions. Sanity must acknowledge
the expected content-addressed asset before the Payload update can commit. A download, validation,
or upload failure leaves the previous Payload asset reference in place. An acknowledged or
ambiguous Sanity upload can leave an unreferenced upstream asset after rollback. Separate resize
requests still require host Sharp.


## Video poster replacement

A video Asset document owns one active poster, its source timestamp, and the shared root-level focal
coordinates. Poster frame seeking and canvas capture are local browser operations; no bytes are sent
until the editor stages the frame and the user saves the document. Finalization revalidates the owning
document and source video asset. A stale poster request fails if the video has changed. The poster update uses a Payload update,
so drafts, versions, access control, and normal document persistence still apply. A failed document
write does not replace the active poster metadata.

The built-in Admin submits a bounded poster draft with the document. Payload rechecks the
binding and uploads the poster during the save. The external ticket protocol also has a
poster-specific v2 operation for direct transfer through a compatible transport. The plugin
owns authorization, asset validation, and persistence on both paths. Poster replacement/removal
queues cleanup for the old poster in the same Payload transaction as the update.

Sanity asset IDs are content-addressed, not exclusive ownership claims. Upload deduplication is opt-in with `dedupeUploads: true` and applies to creates. It rejects a duplicate Payload media create by file SHA-1; it does not establish that the Sanity asset is unused elsewhere.

PostgreSQL uses a transaction-scoped advisory lock keyed by the file hash through upload completion. Other adapters serialize only the preflight lookup within one process. Concurrent processes can still create duplicate Payload rows. Sanity may return the same content-addressed asset for identical bytes.

## Payload-generated image sizes

For configured upload collections, the plugin disables generated Payload image sizes. When host Sharp is
configured it sets `upload.imageSizes: []`; without Sharp it omits that option. Use Sanity CDN URL
parameters for resized variants.

The plugin does not remove existing `sizes` data from media documents. Existing derivatives are not rewritten or deleted.

## Local media deletion and references

`preventDeleteWhenReferenced` defaults to `true`. It blocks deleting a Payload media document while supported Payload upload, relationship, or rich-text references remain.

- PostgreSQL uses transaction-scoped locks to serialize supported Payload reference writes and guarded media deletion.
- SQLite and other adapters without those locks fail guarded deletion with `503`.
- `preventDeleteWhenReferenced: false` disables the guard.
- Direct SQL and external database writes bypass Payload hooks and the guard.
- Internal deduplication cleanup bypasses the guard using a request-local plugin marker. Caller-supplied `req.context` values, including `skipCloudStorage`, do not bypass reference protection.

This protects Payload media rows across supported current, draft, and historical references. It does not
inspect arbitrary URLs, every Sanity dataset, or external systems. Remote cleanup is a separate,
post-commit operation described in [asset lifecycle](./asset-lifecycle.md).

## Automatic asset cleanup

`deleteSanityAssets` defaults to `true`. A hidden Payload outbox collection stores cleanup candidates
in the same database transaction as an asset delete, replacement, physical crop, or poster change. The
plugin installs a post-commit callback on Payload's transaction adapter: it runs the Sanity mutation
only after the adapter confirms commit. Rollback removes the cleanup candidate with the associated
Payload change, so the prior Sanity asset remains in use. The normal media-reference guard remains in
place and is independent of this cleanup.

The automatic runner requires the supported PostgreSQL adapter and transaction-scoped advisory locks.
On other adapters the plugin warns and skips remote cleanup; it does not guess. PostgreSQL apps using
generated migrations must deploy the new `sanity-storage-asset-cleanup` collection schema before
enabling this plugin version. Plugin initialization and schema migration do not sweep existing Sanity
assets.

Cleanup is scoped to the exact configured `(projectId, dataset, assetId)`. It rechecks current Payload
rows, drafts and media versions while holding the asset hash lock, then queries Sanity's raw document
perspective for incoming references. It retains assets still used by either system, assets outside the
configured project/dataset, and IDs without a recognized Sanity content hash. Sanity's strong-reference
check remains the final guard against a concurrent strong reference. A Sanity-side reference conflict
is retained rather than removed.

Use a dataset dedicated to assets managed by this plugin. A successful upload response cannot prove
ownership because Sanity deduplicates identical content. The plugin cannot discover URLs retained in
external databases or systems. Set `deleteSanityAssets: false` for a shared dataset or whenever
ownership is uncertain.

### Retry and partial failure

If Sanity returns an error, the durable outbox record remains pending. The Payload operation reports an
error explaining that its database changes committed but remote cleanup failed; it never claims the
Sanity asset was deleted. Retry records with the admin-only `POST /api/sanity-storage/assets/reconcile`
route. It processes up to 100 pending or retained records per request and returns per-run counts. The
runner treats an already missing Sanity asset as success, so a crash after Sanity deletion but before
removing the outbox record is safe to retry. Reference conflicts are retained and can be rechecked by
the same route after the reference is removed. The response indicates when another bounded batch remains.

Sanity CDN caches may continue serving a deleted asset temporarily. A Payload database restore cannot
restore physically deleted Sanity bytes; disaster recovery must back up the Sanity dataset or retain
source files separately.

## Asset access and URLs

This package uploads dataset assets with Sanity's Content Lake Asset API. Dataset assets are publicly accessible through the Sanity Asset CDN, even when the dataset itself is private. Private Sanity Media Library assets and signed delivery URLs are not supported.

Payload's adapter defaults to direct CDN URLs with `disablePayloadAccessControl: true`. Set it to `false` to route generated file URLs through Payload's file-delivery proxy. This cannot make an already exposed Sanity CDN URL private.

Unavailable assets clear hydrated Payload `url` and `thumbnailURL` values when media sanitization runs. URLs already copied to caches, logs, emails, or other systems remain outside plugin control.

The plugin's image URL builder only adds transformations to supported Sanity image URLs. Non-image file URLs are returned unchanged. A file URL is not an image derivative.

## Sync endpoints

With `sync.enabled: true`, the plugin registers webhook and reconcile endpoints under `/api/sanity-storage/sync` by default.

| Condition | Behavior |
| --- | --- |
| Webhook body is empty | `400`. |
| Body exceeds `sync.webhook.maxBodySizeBytes` | `413`; default limit is `262144` bytes. |
| HMAC is missing or invalid | `401`; no media update occurs. |
| HMAC is valid | The handler processes the Sanity event. |
| Reconcile route is disabled | No reconcile endpoint is registered. |
| Reconcile authorization fails | Request is rejected by the configured access function. |

The webhook signature covers the raw request bytes. Parsing and reserializing JSON before verification changes the signed body. The configured body limit applies to the webhook handler; Payload multipart upload limits and reverse-proxy limits are separate.

Webhook payloads must carry the configured Sanity `projectId` and `dataset` (for GROQ-powered webhooks, project both `sanity::projectId()` and `sanity::dataset()`). Missing or mismatched scope is ignored before any media lookup or write. A present but malformed upstream asset is an error, not proof that the asset is missing, so it cannot authorize deletion.

Webhook handlers are safe to repeat because Sanity may retry delivery. `onDeleted: 'mark'` (default)
marks media unavailable, and the row stops returning its URLs. `onDeleted: 'delete'` removes matching
Payload media rows, subject to the reference guard. This Sanity-to-Payload synchronization behavior
does not itself delete Sanity assets.

`onDeleted: 'delete'` is rejected when a webhook and direct `upload.transport` are both enabled. An
external transport creates its Sanity asset before Payload begins finalization, so the Payload
transaction cannot serialize that remote write against the webhook's hash lock. Use `onDeleted:
'mark'` with an external transport, or use internal uploads if delete-on-webhook semantics are
required. Payload-initiated automatic cleanup remains transport-independent.

Reconcile checks batches of media rows and reports duplicate assets for operator action; it does not automatically delete duplicate Payload rows or remote assets. Reconcile is protected by `sync.access`, which defaults to the admin auth collection.

## Failures and recovery

- A Sanity upload error fails the upload; a later Payload persistence error can leave the Sanity asset behind.
- A webhook authentication or body-size failure returns an error without applying the event.
- A Sanity or Payload sync failure is recorded in media sync status or logs; sync reconcile can recheck unavailable rows.
- A cleanup failure leaves a durable outbox record and is retryable through the asset cleanup reconcile route.
- Unavailable media is marked by sync status. Replace or remove the Payload row through the normal Payload admin; the plugin does not register a recovery UI.
- Logs use a fixed prefix and structured context. Do not include write tokens, webhook secrets, or raw request bodies in custom logs.

## Cache behavior

Sanity caches Asset CDN URLs and transformed variants independently from frontend caches. Cache invalidation integrations such as [`@klnap/revalidation`](https://www.npmjs.com/package/@klnap/revalidation) do not purge Sanity's CDN. A replacement has a new content-addressed URL; the old URL can remain available temporarily after the old asset is deleted.
