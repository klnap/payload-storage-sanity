# Payload sandbox

This is a small, runnable Payload application for manually exploring
`@klnap/payload-storage-sanity` from inside the repository. It uses PostgreSQL,
Payload's real App Router integration, a media collection with public read access, and
an `articles` collection with drafts and media references. It is not a test
fixture and does not run browser tests.

## Start it

Requirements: Bun 1.4.5, Node.js supported by Payload, Docker Desktop, and a
disposable Sanity project/dataset with an API token that can upload assets.

From the package root, install dependencies and start the playground:

```sh
bun install
bun run dev
```

The root command starts PostgreSQL in Docker and then runs both `turbo watch`
development tasks. Turbo builds the local workspace plugin and generates the
Payload types and import map before starting the app. It rebuilds the package
when its source changes. Open <http://127.0.0.1:4700/admin> and create the first
user; the Next.js consumer is available at <http://127.0.0.1:4800>.
PostgreSQL is available at `127.0.0.1:55440`. Set
`SANITY_PROJECT_ID`, `SANITY_DATASET`, and `SANITY_API_TOKEN` in the shell or
`examples/payload-sandbox/.env.local` to enable real uploads; placeholder Sanity
values let the admin preview start without a Sanity project. Package dependency
changes require restarting `bun run dev`.
Images, videos, audio, PDFs, and plain text are enabled. The Articles collection
lets you try drafts, media references, and deletion protection. The sandbox leaves
Payload's Sharp option unset. Uploads use the internal transport by default.
The Media collection includes localized Caption and Credit fields for English
and Polish content locales; the admin interface remains English by default.

Press `Ctrl+C` to stop Payload and Next.js. PostgreSQL stays running and preserves
data. Run `bun run db:down` from the package root to stop it; add `-v` to the
Docker Compose command when you also want to delete the sandbox database.

## Verify Cloudflare uploads locally

Use an existing disposable Sanity dataset. In `examples/payload-sandbox/.env.local`, set
`SANITY_API_TOKEN` to its write token and verify `SANITY_PROJECT_ID` and `SANITY_DATASET` point to that
dataset. The local Worker uses Payload's signed ticket to select the same project and dataset.
Set `SANITY_UPLOAD_WORKER_URL` to `http://127.0.0.1:8787` and `SANITY_UPLOAD_SECRET` to a shared secret
of at least 32 bytes. Keep the generated secret if these settings are already present.

From the package root, run `bun install` and then `bun run dev`. In a second terminal, start
Wrangler in local mode from the sandbox:

```sh
cd examples/payload-sandbox
bun run dev:worker
```

The command builds the workspace plugin and injects the sandbox's upload secret and token
into Wrangler's process environment. It leaves the Worker's `.dev.vars` untouched. To use
a separate token for the local Worker, set `SANITY_WORKER_API_TOKEN` in the sandbox env file.
Restart both processes if you change the token, project, dataset, or transport settings.
Direct `bun run dev` in the Worker directory uses Wrangler's normal secret lookup.

Open <http://127.0.0.1:4700/admin> and use **Media → Create New** to upload a small JPEG or MP4.
In the browser's Network tab, look for `POST /api/sanity-storage/upload/tickets`, a successful
`POST http://127.0.0.1:8787/sanity-storage/upload`, and the final Payload save. Wrangler logs the
upload as `POST /sanity-storage/upload`. Its root URL returns 404.

To confirm which path a new upload uses, stop Wrangler, select a fresh file, then click **Save**.
The request to port 8787 should fail and Payload should leave the new asset unsaved. Start Wrangler
again to retry. The sandbox transport caps each Worker upload at 100,000,000 bytes.

- Replace an asset, crop a newly selected image before its first save, or crop a video in a
  browser that supports the required WebCodecs encoders. These operations send the resulting file
  through the Worker.
- Crop an already saved image and save. Payload uses the Sanity CDN for the crop, then saves
  the cropped bytes as a new asset through its storage adapter.
- Select a new poster frame and save. The external transport can transfer the prepared poster
  independently of the original video.
- Adjust the shared focal point and save. The change updates the document without uploading a file.

To return to internal uploads, remove or clear **both** `SANITY_UPLOAD_WORKER_URL` and
`SANITY_UPLOAD_SECRET` from `.env.local` and your shell environment, restart `bun run dev`, and stop
the Worker.

## Verify against a deployed test Worker

Use a disposable Cloudflare account or test Worker and an isolated Sanity
project/dataset. Verify the project and dataset in Sanity before enabling
this profile. A dataset name alone cannot establish that it is disposable.
A real deploy requires explicit approval. The existing
Worker lives in `workers/payload-sanity-storage` inside this app and uses
`workspace:*`, so Wrangler bundles the current local package build.

1. Copy `.env.cloudflare.example` to `.env.cloudflare.local` if it is absent.
   Set `PAYLOAD_SECRET` and `SANITY_UPLOAD_SECRET` to separate random values
   of at least 32 bytes. Set `SANITY_PROJECT_ID`, `SANITY_DATASET` and
   `SANITY_API_TOKEN` for the disposable Sanity target.
2. In the Worker directory, create the private `.env.deploy.staging` from
   `.dev.vars.example` if it is absent. Fill `SANITY_API_TOKEN` with the
   Worker's own write token and set `SANITY_UPLOAD_SECRET` to the same value
   as in Payload. Infisical or CI can inject these same two Worker names
   with `--secrets-from-env`. Set `CLOUDFLARE_ACCOUNT_ID` in the deployment
   shell if Wrangler cannot infer the selected test account.
3. Build from the repository root with `bun run build:dist`. From the Worker
   directory, authenticate with `bunx wrangler login`. After approval,
   run `bun run deploy:staging` for the first deployment. Use the resulting
   HTTPS URL as `SANITY_UPLOAD_WORKER_URL` in `.env.cloudflare.local`.
4. Route an HTTPS test origin to `http://127.0.0.1:4700` using your chosen
   proxy or tunnel. Preserve the public host in the forwarded request and set
   that origin as `PAYLOAD_SERVER_URL`. Keep the admin restricted to your test
   users and allow the deployed Worker to reach
   `POST /api/sanity-storage/upload/claim` without an interactive gate. The
   claim route verifies signed tickets. Remove the route when testing ends.
5. From `examples/payload-sandbox` run `bun run dev:cloudflare`. This profile
   binds Payload to loopback and uses a separate Docker project and volume
   on PostgreSQL port 55441. It reads `.env.cloudflare.local` without changing
   the normal sandbox configuration. A secrets manager can render this private file.
   The profile takes its Sanity target and credentials from the file so it cannot
   pick up settings from the normal sandbox or an unrelated shell session.

Once the test Worker exists, configure optional Infisical Secret Sync for
its staging script. Start with the same binding values on both sides and
verify the two destinations before rotating the shared secret.
[Deployment, Worker updates and secret rotation](../../docs/cloudflare-upload-transport.md)

### Live acceptance checks

| Scenario                       | Expected evidence                                                                                                                                                      |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JPEG and MP4 above 4.5 MB      | The full file is sent to the Worker. Payload receives small ticket, claim and save requests and returns a saved media document.                                        |
| File near the ceiling          | A supported file around 95,000,000 bytes saves. A file over 100,000,000 bytes is refused at ticket issuance.                                                           |
| Asset replacement and editing  | Replacement keeps the Payload document ID. Focal changes keep the Sanity asset IDs. A poster-only save keeps the video ID. A physical crop changes the relevant asset. |
| CDN                            | The saved image, video and poster URLs point to the corresponding assets in the test dataset. Check they serve the expected MIME types.                                |
| Interrupted or failed transfer | No media document is finalized. Start the retry with a fresh ticket. If Sanity accepted a file before finalization failed, record any unlinked asset for test cleanup. |
| Authorization and replay       | An unauthenticated request cannot obtain a ticket. An expired ticket is refused. Repeating an already claimed ticket is rejected before a second Sanity transfer.      |

Use development-only files. Record status codes, byte counts and asset IDs
instead of saving bearer tickets, secret values or request headers. Local
`workerd` and PostgreSQL test results are separate from live results.

## Safety and scope

- Keep the app bound to localhost. Restrict any temporary HTTPS ingress for the test profile.
- The example environment file contains placeholders, not credentials.
- `.env.local` is ignored by Git and shared with the local Next.js consumer.
- Sanity assets created during manual use remain in Sanity; this plugin does
  not automatically remove them.
- Do not expose this sample as a public or production application.
- The app build and typecheck verify integration wiring; no browser or UI tests
  are included.
