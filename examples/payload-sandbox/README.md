# Payload sandbox

This is a small, runnable Payload application for manually exploring
`@klnap/payload-storage-sanity` from inside the repository. It uses PostgreSQL,
Payload's real App Router integration, an authenticated media collection, and
an `articles` collection with drafts and media references. It is not a test
fixture and does not run browser tests.

## Start it

Requirements: Bun 1.4.5, Node.js supported by Payload, Docker, and a disposable
Sanity project/dataset with an API token that can upload assets.

From the package repository root, build the local package first so its `dist`
exports exist:

```sh
bun install --frozen-lockfile
bun run build
cd examples/payload-sandbox
cp .env.example .env.local
```

Edit `.env.local` with the test Sanity project's project ID, dataset, and write
token. Then start PostgreSQL and Payload:

```sh
docker compose up -d --wait
bun install
bun run setup
bun run dev
```

Open <http://localhost:3000/admin>, create the first user, then upload media.
Images, videos, audio, PDFs, and plain text are enabled. The Articles collection
lets you try drafts, media references, and deletion protection. Local uploads
use Sanity's internal transport by default.

To stop the database while keeping its data, run `docker compose down`. To
delete the sandbox database and its test data, run `docker compose down -v`.

## Optional Cloudflare transport

Initialize a Worker from the sandbox directory with the package CLI:

```sh
bunx payload-storage-sanity init cloudflare
```

Follow [the Cloudflare transport guide](../../docs/cloudflare-upload-transport.md)
to configure the Worker with the same disposable Sanity project and a separate
transport secret. Set `SANITY_UPLOAD_WORKER_URL` and `SANITY_UPLOAD_SECRET` in
`.env.local`, restart Payload, and the admin upload transport will use the
Worker. Leave both variables empty to use the internal transport.

## Safety and scope

- Keep this application bound to localhost and use only disposable Sanity data.
- The example environment file contains placeholders, not credentials.
- Sanity assets created during manual use remain in Sanity; this plugin does
  not automatically remove them.
- Do not expose this sample as a public or production application.
- The app build and typecheck verify integration wiring; no browser or UI tests
  are included.
