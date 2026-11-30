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
lets you try drafts, media references, and deletion protection. Uploads use
Sanity's internal transport; the sample does not require a separate Worker.
The Media collection includes localized Caption and Credit fields for English
and Polish content locales; the admin interface remains English by default.

Press `Ctrl+C` to stop Payload and Next.js. PostgreSQL stays running and preserves
data. Run `bun run db:down` from the package root to stop it; add `-v` to the
Docker Compose command when you also want to delete the sandbox database.

## Safety and scope

- Keep this application bound to localhost and use only disposable Sanity data.
- The example environment file contains placeholders, not credentials.
- `.env.local` is ignored by Git and shared with the local Next.js consumer.
- Sanity assets created during manual use remain in Sanity; this plugin does
  not automatically remove them.
- Do not expose this sample as a public or production application.
- The app build and typecheck verify integration wiring; no browser or UI tests
  are included.
