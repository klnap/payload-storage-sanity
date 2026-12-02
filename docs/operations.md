# Storage configuration and operations

## Configure Payload

`sanityStorage()` registers the adapter for existing Payload upload collections. It does not create a media collection.

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'

export const storage = sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  collections: {
    media: {
      folder: { image: 'site/images', video: 'site/videos', audio: 'site/audio', file: 'site/files' },
    },
  },
  deleteSanityAssets: true,
})
```

The token is server-only. Omit `collections` to discover eligible upload collections. Full mode is the default. `optimization` controls browser preparation for Payload Admin uploads; REST and Local API calls store the bytes supplied by the caller. `optimization: false` disables preparation. Prepared images and videos are separate from Sanity CDN transformations.

| Option | Default | Purpose |
|---|---|---|
| `apiVersion` | `2026-01-01` | Sanity API version |
| `projectId`, `dataset`, `token` | required | Server-only Sanity project, dataset and write token |
| `collections` | auto-discovered | Map of upload collection slugs to `true` or collection options |
| `mode` | `full` | `full`, `fields-only` or `off` |
| `optimization` | enabled in full mode | Browser preparation limits for Admin uploads; `false` disables preparation |
| `dedupeUploads` | `false` | Reject duplicate media creates by content hash |
| `preventDeleteWhenReferenced` | `true` | Protect Payload media rows referenced by supported relationships |
| `deleteSanityAssets` | `true` | Queue post-commit remote cleanup; use `false` for shared/uncertain ownership |
| `sync` | disabled | Optional webhook and record reconciliation |
| `upload.transport` | internal | Optional signed HTTP upload transport |

See the TypeScript `SanityStorageOptions` declaration for the complete current option contract. The `/admin` and `/admin/video` entrypoints expose Admin components; these are not frontend storefront components.

`optimization` can independently configure `image.maxLongEdge` and video `maxLongEdge`, `maxShortEdge`, `maxFrameRate`, `bitrate` and `removeAudio`, or be set to `false`. Defaults cap images at 4096 pixels on the long edge and video at 1920 × 1080 and 60 fps. The browser prepares files only in the Admin workflow; API uploads are not transformed. Folder paths organize assets in Sanity Media Library and do not move existing or deduplicated assets.

## Image processing

The plugin does not require Sharp. Payload's native server-side image sizes and resize/format options still require the host app to provide Sharp. Managed collections generate no Payload image-size derivatives; Sanity CDN handles responsive delivery. On supported PostgreSQL transaction paths, saved JPEG, PNG and WebP crops can use a bounded Sanity CDN transformation when Sharp is unavailable. Admin browser preparation is not a server-side validation boundary.

## Ownership and lifecycle

Payload owns media documents, editorial fields, relationships, drafts and versions. Sanity owns asset bytes and native asset IDs. Payload stores the Sanity asset snapshot. Content Lake deduplicates identical content, so a successful upload does not prove exclusive ownership.

- Upload first creates or resolves a Sanity asset, then persists the Payload record. If the Payload write fails, an unreferenced Sanity asset can remain.
- Replacement, physical crop and poster changes enqueue cleanup in the Payload transaction. Remote deletion runs only after commit.
- Focal-point-only, poster-time and editorial updates do not replace video bytes.
- Drafts, historical versions, current Payload records and discoverable Sanity references are checked before cleanup.
- Sanity and PostgreSQL do not share an atomic transaction. A successful Payload commit can therefore precede eventual cleanup.

Automatic deletion is supported with PostgreSQL transaction coordination and a dataset dedicated to assets managed by participating plugin writers. The plugin cannot discover arbitrary URLs, external databases or uncoordinated writers. Strong Sanity references are enforced by Sanity at deletion; weak references do not prevent deletion. Disable deletion for shared datasets or external writers that cannot participate in the coordination contract.

## Cleanup and recovery

Cleanup work is stored in the hidden `sanity-storage-asset-cleanup` collection in the same Payload transaction as the mutation. The runner uses PostgreSQL advisory locks, checks full `(project, dataset, asset ID)` identity and current references, then sends a revision-conditioned Sanity delete. Reconcile is bounded; call `POST /api/sanity-storage/assets/reconcile` with an authorized Payload user to process eligible records. The endpoint only processes server-owned outbox work. The configured `sync.access` policy applies, otherwise the default admin access applies.

A confirmed delete or already-missing asset is complete. A reference retains the asset. A timeout, process crash or unclassified conflict can leave the outcome unknown. The durable block remains and prevents plugin-coordinated writers from assigning that asset identity; it does not block unrelated assets. Do not clear the block because time passed, the asset exists, or a request timed out. Sanity transaction IDs and ordinary reads do not prove that an outstanding mutation can no longer execute. Where authoritative history evidence is unavailable, the safe automatic resolution may be unavailable; use different bytes and retain the block pending operator investigation. Do not promise exactly-once deletion or cross-system atomicity.

### Resolve an unknown deletion with positive evidence

The hidden outbox row records the exact project, dataset, asset ID, transaction ID and the error `Sanity deletion outcome is unresolved; asset reuse is blocked.` Keep all application writers and cleanup executors coordinated while investigating.

1. Read the exact outbox row and note its ID, asset identity and `transactionId`. Do not change the transaction ID or expected revision.
2. With authorized Sanity read credentials, query the History API for that asset and transaction, for example `GET /data/history/{dataset}/transactions/{assetId}?excludeContent=true&fromTransaction={transactionId}`. Accept evidence only if the response contains that exact transaction ID and a mutation deleting that exact asset document.
3. If the history entry is absent, expired, inaccessible, or does not show the exact deletion, keep the block. Absence of history is not proof that the request was never sent. History access and retention depend on the Sanity plan; ordinary upload and confirmed cleanup do not require History API.
4. After exact positive confirmation, stop every application writer and cleanup executor sharing this database and dataset. Back up the row, re-read it through privileged Payload Local API, and confirm the unresolved marker, transaction ID and full asset identity are unchanged.
5. Remove only that outbox row through the application's privileged Payload Local API, then resume writers and executors. Do not use a generic force-unlock or clear other cleanup rows.

If the exact positive evidence cannot be obtained, there is no safe automatic unlock. Keep the row and use different bytes; contact the storage administrator with the sanitized row identity and transaction ID. Never infer completion from an ordinary asset read, a timeout, restart, transaction-ID conflict or expired database lock.

Before enabling cleanup, deploy Payload's generated schema migration for the outbox and run the [PostgreSQL asset-field migration](./migrations/postgres-upgrade.md) when upgrading from the documented legacy schema. Coordinate all application writers during upgrades; mixed old/new writers do not share the durable guard. Keep a restorable database backup and treat Sanity files under the same disaster recovery policy. A database restore cannot restore a deleted remote asset.

## Upload transports and access

Internal upload sends file bytes through Payload. Optional Cloudflare Worker transport moves the body directly from the browser to the Worker; Payload still issues signed tickets and finalizes the record. The Worker is optional and has its own request limits. Run the Worker locally with Wrangler/workerd using the example under `examples/payload-sandbox/workers/payload-sanity-storage`.

Configure the optional transport in the Payload server config:

```ts
import { cloudflareTransport } from '@klnap/payload-storage-sanity/cloudflare-transport'

sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  collections: { media: true },
  // Keep the project, dataset, token and signing secret on the server.
  upload: {
    transport: cloudflareTransport({
      workerUrl: process.env.SANITY_UPLOAD_WORKER_URL!,
      secret: process.env.SANITY_UPLOAD_SECRET!,
    }),
  },
})
```

The Worker needs its own Sanity write token and the same private signing secret as Payload. Never expose either in browser configuration. Hosted deployment is separate from local workerd testing.

Sanity CDN URLs are public to anyone who knows the URL, even for private datasets. `disablePayloadAccessControl: false` can route generated Payload URLs through Payload, but it does not make an already exposed direct CDN URL private. Browser optimization is a convenience, not a server-side validation boundary.

Optional synchronization receives signed events and can reconcile Payload records with Sanity state. It is separate from cleanup and does not delete assets. Reconciliation and usage routes require appropriate Payload access. Usage metrics may be project-wide.
