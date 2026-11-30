# Payload sandbox

This is a small, runnable Payload application for manually exploring
`@klnap/payload-storage-sanity` from inside the repository. It uses PostgreSQL,
Payload's real App Router integration, an authenticated media collection, and
an `articles` collection with drafts and media references. It is not a test
fixture and does not run browser tests.

## Start it

Requirements: Bun 1.4.5, Node.js supported by Payload, Docker Desktop, and a
disposable Sanity project/dataset with an API token that can upload assets.

Install dependencies once and create a local environment file:

```sh
bun install --frozen-lockfile
cd examples/payload-sandbox
bun install
cp .env.example .env.local
```

Edit `.env.local` with the test Sanity project's project ID, dataset, and write
token. Then start the whole sandbox with one command:

```sh
bun run dev
```

The command builds the local plugin, refreshes sandbox dependencies, starts
PostgreSQL in Docker Desktop and waits for it to become healthy, generates the
Payload import map and types, then
starts Payload/Next.js on the host. Docker runs only PostgreSQL; the local app
connects through `127.0.0.1:5433`. Open <http://localhost:3000/admin>, create
the first user, then upload media. The dev command refreshes the sandbox's local
plugin copy after each package build and watches `src`; saving package source or
style changes rebuilds the package so Next.js can refresh the running preview.
Restart `bun run dev` after changing package dependencies.
Images, videos, audio, PDFs, and plain text are enabled. The Articles collection
lets you try drafts, media references, and deletion protection. Uploads use
Sanity's internal transport; the sample does not require a separate Worker.
The Media collection includes localized Caption and Credit fields for English
and Polish content locales; the admin interface remains English by default.

Press `Ctrl+C` to stop Payload/Next.js. PostgreSQL stays running so its data is
preserved. To stop PostgreSQL while keeping its data, run `docker compose down`.
To also delete the sandbox database and its test data, run `docker compose down -v`.

## Safety and scope

- Keep this application bound to localhost and use only disposable Sanity data.
- The example environment file contains placeholders, not credentials.
- `.env.local` is ignored by Git and read by the local Payload process.
- Sanity assets created during manual use remain in Sanity; this plugin does
  not automatically remove them.
- Do not expose this sample as a public or production application.
- The app build and typecheck verify integration wiring; no browser or UI tests
  are included.
