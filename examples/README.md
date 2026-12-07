# Examples

The repository includes a Payload Admin sandbox, a Next.js frontend consumer, and an optional Cloudflare upload Worker.

## Local development

Requirements:

- Bun 1.4.5.
- A supported Node.js version.
- Docker.
- A disposable Sanity project for upload operations.

Configure `examples/payload-sandbox/.env.local`:

```dotenv
SANITY_PROJECT_ID=your-project-id
SANITY_DATASET=development
SANITY_API_TOKEN=your-server-side-token
```

From the package root:

```bash
bun install
bun run dev
```

Open:

- Payload Admin: <http://127.0.0.1:4700/admin>
- Next.js consumer: <http://127.0.0.1:4800>

The sandbox uses PostgreSQL, upload collections, drafts, and media relationships. The frontend consumer reads the sandbox's Frontend Playground global.

Video playback depends on browser codec support.

Stop the development processes with Ctrl+C.

The sandbox runs asset cleanup, which deletes Sanity assets that its database no longer references. `bun run dev` and `bun run dev:dual` therefore refuse a `production` dataset.

To compare processing modes side by side, run `bun run dev:dual`. It starts the browser mode on port 4700 and the server mode on port 4701, each with its own empty database and its own disposable dataset:

```bash
SANITY_DATASET_BROWSER=pss-browser SANITY_DATASET_SERVER=pss-server \
PAYLOAD_SANITY_FFMPEG_DIR=/path/to/ffmpeg-bin bun run dev:dual
```

Create both datasets in your Sanity project first. The server mode needs FFmpeg and ffprobe 7.1 or newer. Add the Admin origins to the project's CORS origins, or Sanity's CDN rejects cropped poster previews.

Stop the sandbox database with:

```bash
bun run db:down
```

## Optional Worker

See the [Cloudflare upload Worker example](./payload-sandbox/workers/payload-sanity-storage/README.md).

Use disposable assets and private credentials. Remove only test assets whose ownership can be established.

See the [package README](../README.md) for the public configuration contract.
