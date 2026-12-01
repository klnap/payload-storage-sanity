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
  fails after the Sanity upload succeeds, the new asset can remain unreferenced. Upload response data
  alone is not evidence that the asset is exclusive: Sanity deduplicates identical content.
- **Replacement and crop:** the Payload document points to the new Sanity asset. After the Payload
  transaction commits, the previous asset becomes a cleanup candidate. The same applies to a changed
  or removed video poster. Focal-point-only, poster timestamp, and editorial metadata updates do not
  replace the video bytes.
- **Deletion:** the normal Payload reference guard still blocks deleting a media row referenced by
  supported Payload documents, drafts, or historical versions. Once the deletion commits, the plugin
  checks whether the Sanity asset remains in use before deleting it.
- **Restoration:** a historical media version remains a reference to its file and poster. The plugin
  retains those Sanity assets so Payload version restoration can continue to use them.
- **Sync:** `sync.onDeleted` controls the Payload response to an asset already deleted in Sanity. It is
  separate from Payload-initiated cleanup and never deletes Sanity assets itself.

## Automatic Sanity asset cleanup

`deleteSanityAssets` defaults to `true`. Set it to `false` to disable all automatic physical deletion:

```ts
sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  deleteSanityAssets: false,
})
```

Automatic deletion requires the **PostgreSQL Payload adapter** with its transaction-scoped advisory
locks. The plugin records cleanup work in a hidden `sanity-storage-asset-cleanup` collection in the
same Payload transaction as a delete, replacement, crop, or poster change. It runs the Sanity mutation
only after Payload's database commit succeeds. On adapters without the required transaction support,
the plugin warns at startup and retains Sanity files. Existing guarded media deletion may independently
fail closed with `503` when reference locking is unavailable.

Before removing an asset, the cleanup runner takes the shared Sanity content-hash lock, then checks:

1. No configured media collection's current document, draft, or historical version uses the asset as
   its file or poster.
2. No document in the configured Sanity project and dataset references the asset. The check reads the
   raw perspective, including published documents and drafts; the Sanity delete API also rejects a
   deletion that races with a strong reference.
3. The asset ID and CDN URL match the configured project and dataset and use a recognized content hash.

The identity is always the full `(projectId, dataset, assetId)` tuple. An already missing asset is an
idempotent success. A reference found in Payload or Sanity retains the file. A permission, timeout,
rate-limit, or other mutation failure leaves a durable retry record; the Payload operation reports
that its database changes committed but Sanity cleanup is pending. An admin can retry pending and
retained records with `POST /api/sanity-storage/assets/reconcile`. The route uses the default Payload
admin-auth-collection access policy and returns attempted, deleted, retained, and failed counts. It
also indicates whether additional records remain for another bounded reconciliation request.

### Dataset ownership requirement

Enable automatic cleanup only when the configured Sanity dataset is dedicated to assets managed by
this plugin. Sanity's content-hash deduplication means a successful upload can return an asset that
already existed; it does not prove that the plugin exclusively owns the file. In a shared dataset,
another application may manage an unreferenced asset by URL or keep references outside Sanity. The
plugin cannot discover those external uses. Set `deleteSanityAssets: false` for shared datasets or
when asset ownership is uncertain. Sanity references inside the same dataset are checked and retained,
but external URLs, databases, backups, logs, and systems are not discoverable.

The built-in Payload reference guard protects media-document relationships; Sanity cleanup separately
checks asset identity across media rows and versions. Do not disable the reference guard if your content
must not retain dangling Payload relationships.

The outbox collection is part of the Payload schema. Applications using generated database migrations
must generate and deploy the migration that creates it before enabling this plugin version. See the
[PostgreSQL upgrade guide](./migrations/postgres-upgrade.md). No cleanup runs during plugin initialization
or as a migration, so existing Sanity datasets are not swept.

Deleting a Sanity asset does not immediately purge its CDN cache; a previously known URL can continue
to resolve temporarily. A Payload database backup alone cannot restore a physically deleted Sanity
file. Back up or retain Sanity assets under the same disaster-recovery policy as the Payload database.

## Consistency boundary

Payload and Sanity are separate systems, so no transaction spans both. The transactional cleanup
record prevents deleting a Sanity asset before Payload commits. A crash or failed Sanity mutation after
commit leaves the record available for retry. A successful Sanity deletion followed by a Payload
outbox-delete failure is also safe to retry because missing assets are treated idempotently. A failed
Payload write can still leave an unreferenced new Sanity asset. The reference guard and cleanup scans
cover supported Payload references; they cannot discover arbitrary URLs or external systems.

## Security

Payload applies collection and document access on plugin routes. Direct uploads bind tickets
and receipts to a configured target, user, operation, and one-time claim. Sync accepts only
signed events for the configured project and dataset. Reference protection and usage reporting
respect their own access boundaries. A shared Sanity project uses project-wide usage metrics,
so grant access to those statistics only to users entitled to see them.

Report vulnerabilities through the [security policy](https://github.com/klnap/payload-storage-sanity/blob/main/SECURITY.md).
