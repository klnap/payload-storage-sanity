# Upload transports

All transports store assets in the configured Sanity Content Lake dataset. Payload owns
authorization and document persistence. Choose a transport based on how file bytes can reach Sanity
from your hosting environment.

| Transport | File path for supported Admin uploads | When to use it |
| --- | --- | --- |
| Internal (default) | Browser → Payload → Sanity | Your Payload host can receive the upload body. No extra service or signing secret is needed. |
| Cloudflare Worker | Browser → Worker → Sanity | The Payload host has a restrictive request body limit, or you want the file transfer outside Payload. |
| Custom HTTP | Browser → your endpoint → Sanity | You operate an upload service that can implement the signed protocol. |

For direct uploads, Payload issues a ticket after checking the editor's permissions, records
the transport's claim, then verifies the signed receipt and rechecks authorization when saving.
The Worker streams the prepared file. Browser media preparation occurs before this transfer.
REST and Local API file uploads continue through Payload.

## Cloudflare and Vercel

A Vercel-hosted Payload app commonly runs into the default **4.5 MB** Functions request-body
limit, including multipart overhead. Vercel documents a **20 MiB** public beta for eligible
runtimes and configurations. Check the effective limit of your deployment. With the optional
Worker transport, the file body goes to Cloudflare and only the ticket, claim, and save
requests reach Payload. The Admin can include a bounded poster draft in its save request,
and that request still faces the host's body limit.
[Vercel Functions limits](https://vercel.com/docs/functions/limitations#request-body-size)

Use the [Cloudflare setup guide](./cloudflare-upload-transport.md) for scaffolding, naming, local
development, deployment, runtime secrets, CI, Infisical, and upgrades. You can continue to use
the internal transport on a host that supports your typical file size.

## Limits

| Layer | Effective constraint |
| --- | --- |
| Payload plugin | Configured collection and media-type limits apply to uploaded bytes. Browser preparation has separate source and output ceilings. |
| Built-in Cloudflare transport | 50 MiB by default, configurable up to 100 MB (100,000,000 bytes). |
| Cloudflare HTTP | On a Cloudflare domain, Free and Pro plans allow 100 MB request bodies, Business 200 MB, and Enterprise up to 5 GB through self-service zone settings. Verify the actual limit for your endpoint. |
| Sanity Content Lake | 100 MB HTTP request body and five minutes to complete a dataset asset upload. |

The five minutes measure the upload operation, independent of the duration of a video. The lowest
applicable cap controls a request. Factor in multipart overhead on paths that use it, and account
for host, proxy and Cloudflare resource constraints. [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/) ·
[Sanity technical limits](https://www.sanity.io/docs/content-lake/technical-limits) ·
[Browser processing limits](./asset-optimization.md)

## Custom HTTP transport

A custom endpoint must implement the signed upload protocol. Configure it under `upload.transport`:

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'

sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  upload: {
    transport: {
      endpoint: process.env.SANITY_UPLOAD_TRANSPORT_URL!,
      maxSizeBytes: 50 * 1024 * 1024,
      protocolVersion: 1,
      secret: process.env.SANITY_UPLOAD_TRANSPORT_SECRET!,
    },
  },
})
```

The transport URL must use HTTPS in production; localhost HTTP is allowed only outside production. The shared signing secret must contain at least 32 UTF-8 bytes and must remain server-side in Payload and the trusted transport. Configure `serverURL` as an HTTPS origin reachable by the transport. External transports require the verified PostgreSQL adapter and its transaction support; other database adapters fail during Payload initialization.

The transport endpoint must allow browser `POST` requests from the Payload admin origin, including the `Authorization` and `Content-Type` headers. Handle the corresponding CORS preflight; never allow arbitrary origins with credentials.

This example uses version 1 for main assets. Both versions use this flow:

1. The admin sends `POST` to `/api/sanity-storage/upload/tickets` with the collection, operation, replacement document ID when applicable, filename, MIME hint, and declared byte count. Payload authenticates the user, checks create/update access, applies size policy, and signs a five-minute ticket bound to the operation and configured Sanity project/dataset.
2. The browser sends `POST` to the configured transport endpoint with `Authorization: Bearer <ticket>`, the file's `Content-Type`, and the raw file body.
3. Before transferring bytes, the transport sends `POST` to the signed `claimEndpoint` from the ticket (`/api/sanity-storage/upload/claim` with the default API base) with the same bearer ticket. It may transfer only after Payload returns `201` and a JSON response with `status: "claimed"` and the matching `protocolVersion`. A `409` response means the ticket was already claimed or finalized; the transport must not transfer bytes.
4. The transport streams no more than the signed `maxSize`, verifies the actual byte count against the ticket, uploads only to its fixed Sanity target, and returns JSON `{ "receipt": "<signed-token>" }`. The receipt binds the Sanity asset ID and upload metadata to the ticket.
5. Payload verifies the ticket and receipt, checks the durable claim, rechecks user and document authorization, fetches the asset from the configured Sanity project, and runs the shared metadata, folder, and Payload finalization lifecycle in the same database transaction.

Ticket claims include the version, audience, claim endpoint, nonce, authenticated subject, collection, operation and optional document ID, project, dataset, filename, MIME hint, declared size, maximum size, issue time, and expiry. Receipt claims include the version, audience, nonce, project, dataset, Sanity asset `_id`, filename, MIME hint, actual size, and issue time. Use `verifySanityUploadTicket`, `signSanityUploadReceipt`, and the matching receipt/context verification helpers from the protocol subpath; do not implement alternate token parsing or signing.

Version 2 supports direct transport of posters and is used by the bundled Cloudflare transport.
For a poster ticket, preserve the signed role, subject, collection, operation, target, source
asset ID and frame time in the version 2 receipt. Finalize posters through the plugin's
poster endpoint rather than attaching a poster receipt as the main upload context. A version
1 transport can move main assets. The built-in Admin submits poster drafts with the
document save, including when a direct transport sends the main video. The distinct
v2 poster route serves integrations that use the signed poster operation.
See the [public protocol types](./configuration.md#public-package-entries).

The claim endpoint returns `401` for missing, invalid, or expired tickets, `201` for the first durable claim, `409` for an existing claim or finalization, and `500` when the claim cannot be persisted. Ticket creation returns `403` when the user lacks access and `413` when the declared size exceeds policy. The protocol does not define a success fallback: failed external uploads must surface as errors.

Custom HTTP transports implement this protocol; they do not provide Payload browser/server modules or import-map entries. The public `@klnap/payload-storage-sanity/upload-protocol` entry exports framework-independent Web Crypto helpers and protocol types. Cloudflare is a transport implementation of the same contract, not a privileged path.

The transport's `maxSizeBytes` is a hard transfer ceiling. Payload also applies configured media-type limits when issuing tickets and rechecks Sanity's actual asset size before finalization. Transport failures never fall back silently to the internal upload.

Direct HTTP uploads cannot be transaction-locked against a separate Sanity deletion webhook because
the transport creates the remote asset before Payload finalization. For this reason,
`upload.transport` cannot be combined with `sync.onDeleted: 'delete'` when a webhook is configured.
Use the default `onDeleted: 'mark'` policy, or keep the internal upload transport when Payload-row
deletion on Sanity asset deletion is required. Internal uploads take a content-hash advisory lock
only when this delete webhook behavior is active.
