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

The command builds the workspace plugin and writes the Worker's ignored `.dev.vars` from the
sandbox environment. It maps `SANITY_API_TOKEN` to `SANITY_TOKEN` and `SANITY_UPLOAD_SECRET` to
`UPLOAD_TRANSPORT_SECRET`. Edit the token once in the sandbox env file. Restart both processes
if you change the token, project, dataset, or transport settings. See the [Worker environment guide](https://developers.cloudflare.com/workers/configuration/secrets/#local-development-with-secrets).

Open <http://127.0.0.1:4700/admin> and use **Media → Create New** to upload a small JPEG or MP4.
In the browser's Network tab, look for `POST /api/sanity-storage/upload/tickets`, a successful
`POST http://127.0.0.1:8787/sanity-storage/upload`, and the final Payload save. Wrangler logs the
upload as `POST /sanity-storage/upload`. Its root URL returns 404.

To confirm which path a new upload uses, stop Wrangler, select a fresh file, then click **Save**.
The request to port 8787 should fail and Payload should leave the new asset unsaved. Start Wrangler
again to retry. The transport defaults to a 50 MiB file limit.

- Replace an asset, crop a newly selected image before its first save, or crop a video in a
  browser that supports the required WebCodecs encoders. These operations send the resulting file
  through the Worker.
- Crop an already saved image or select a new frame for a saved video and save. Payload commits
  the saved image crop and the poster through the server-side Sanity adapter. A poster-only change
  keeps the original video bytes.
- Adjust the shared focal point and save. The change updates the document without uploading a file.

To return to internal uploads, remove or clear **both** `SANITY_UPLOAD_WORKER_URL` and
`SANITY_UPLOAD_SECRET` from `.env.local` and your shell environment, restart `bun run dev`, and stop
the Worker.

## Safety and scope

- Keep this application bound to localhost and use only disposable Sanity data.
- The example environment file contains placeholders, not credentials.
- `.env.local` is ignored by Git and shared with the local Next.js consumer.
- Sanity assets created during manual use remain in Sanity; this plugin does
  not automatically remove them.
- Do not expose this sample as a public or production application.
- The app build and typecheck verify integration wiring; no browser or UI tests
  are included.
