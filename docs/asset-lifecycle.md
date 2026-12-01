# Architecture and asset lifecycle

This page explains which system owns what, how the two stay in step, and what a delete or crop does.
For option names, see [configuration](./configuration.md). For error and locking behavior, see
[failure semantics](./FAILURE_SEMANTICS.md).

## Ownership and data model

| Data or responsibility | Owner |
|---|---|
| Media document, editorial fields, relationships, and version history | Payload |
| Filename, MIME type, size, dimensions, and shared focal coordinates | Native Payload upload fields |
| Upstream asset details | Sanity. Payload keeps a snapshot in `sanity.asset`. |
| Poster and frame time | Payload stores `poster.sanity.asset` and `poster.timestamp` on the owning video. |
| File bytes and asset ID | Sanity Content Lake |
| On-demand image variants | Sanity Image API and Asset CDN |

Browser preparation runs before upload. Payload handles authorization and persistence with
the selected transport. Media consumers usually read a populated `Asset`, which exposes
presentation data while omitting full Sanity snapshots. Snapshot reads in normal full-mode
API access are restricted to users with Payload admin access. A trusted Local API call can
override field access, so keep access overrides server-side.
[Asset population](./media-population.md) · [Upload transports](./upload-transports.md)

## Access and CDN delivery

Plugin uploads are ordinary Sanity Content Lake dataset assets. Their CDN URLs are public, even when the
dataset is private. Sanity Media Library's private assets and signed URLs are a separate system and are
not used here.

Payload's access control protects Payload API records. By default, generated file URLs point straight to
Sanity and bypass Payload's file-delivery proxy (`disablePayloadAccessControl: true`). Setting it to
`false` routes generated URLs through Payload. That does not make an exposed Sanity CDN URL private.

Treat every uploaded file as publicly fetchable once its URL is known.

## Synchronization

Payload rows and Sanity assets can diverge when someone changes or deletes an asset in Sanity. Optional
sync repairs this:

- A signed webhook at `/api/sanity-storage/sync/webhook` processes Sanity events. Its GROQ projection must include `projectId: sanity::projectId()`, `dataset: sanity::dataset()`, and the changed asset IDs; events without an exact project and dataset match are ignored. Sanity may retry them, so handlers are safe to repeat.
- A batch reconcile endpoint at `/api/sanity-storage/sync/reconcile` checks rows in batches against Sanity and
  reports duplicates. By default it writes sync status and the `sanity.asset` data it reads back. A request
  with `dryRun: true` only reports. Neither mode deletes a Sanity asset.
- `onDeleted: 'mark'` (default) marks the row unavailable, and the row stops returning its URLs.
- `onDeleted: 'delete'` removes the row, subject to the reference guard.

Webhook delivery is not guaranteed in real time. Run reconcile to recover from missed events. Neither
setting deletes a Sanity asset.

## Lifecycle

- **Upload:** uploads the Sanity asset, then creates the Payload media document. If Payload persistence
  fails after the Sanity upload succeeds, the Sanity asset stays unreferenced.
- **Replacement:** uploads a new asset and updates the media document. The previous asset is not deleted.
- **Crop:** uploads the cropped bytes as a new asset and points the media document at it. The uncropped
  asset stays in Sanity, and its URL may still work. Physical crop is not guaranteed secure redaction.
- **Video poster:** one active poster and its source timestamp live in the video media document. The
  poster shares the video's root-level focal point. Replaced poster assets are retained because Sanity
  assets may be deduplicated or referenced outside Payload; the package cannot prove exclusive
  ownership and does not perform automatic poster deletion.
- **Deletion:** deletes the Payload row only. Sanity assets are content-addressed and can be shared, so
  check other references before any external cleanup.
- **Sync:** see above. Neither setting deletes a Sanity asset.

Replacement and crop do not revoke shared URLs or clear copies in caches, logs, or other systems. The
package runs no destructive cleanup of Sanity assets, including replaced technical posters. If you need
cleanup, use a separate operator-managed process that checks Sanity references and shared ownership.

## Consistency boundary

Payload and Sanity are separate systems, so no transaction spans both. A failed Payload write can leave
an unreferenced Sanity asset. A delete in Payload leaves the Sanity asset in place. Webhooks and
reconcile close most drift, but not instantly. The reference guard covers supported Payload references,
including drafts and historical versions; it does not inspect arbitrary URLs, Sanity documents, or
external systems.

## Security

Payload applies collection and document access on plugin routes. Direct uploads bind tickets
and receipts to a configured target, user, operation, and one-time claim. Sync accepts only
signed events for the configured project and dataset. Reference protection and usage reporting
respect their own access boundaries. A shared Sanity project uses project-wide usage metrics,
so grant access to those statistics only to users entitled to see them.

Report vulnerabilities through the [security policy](https://github.com/klnap/payload-storage-sanity/blob/main/SECURITY.md).
