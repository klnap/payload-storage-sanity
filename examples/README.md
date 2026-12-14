# Examples

The repository includes a Payload Admin sandbox, a Next.js frontend consumer, and an optional Cloudflare upload Worker.

## Local development

Requirements:

- Bun 1.4.5.
- A supported Node.js version.
- Docker.
- A disposable Sanity project or dedicated disposable dataset for upload operations.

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

The sandbox runs asset cleanup, which can delete Sanity assets that its database no longer references. `bun run dev` and `bun run dev:dual` therefore refuse a `production` dataset. Use a disposable dataset exclusively owned by that sandbox. Never point a database copy or a second sandbox at a dataset used by another application with cleanup enabled.

To compare processing modes side by side, run `bun run dev:dual`. It starts the browser mode on port 4700 and the server mode on port 4701, each with its own empty database and its own disposable dataset. Each Payload instance also gets the same Next.js consumer frontend, with the processing mode shown at the top.

Both panels resize images proportionally to a maximum long edge of 3840 px and keep compliant images unchanged. Video uses the Full HD and 60 fps limits with adaptive bitrate for required encoding.

| Mode    | Payload Admin                 | Frontend                |
| ------- | ----------------------------- | ----------------------- |
| Browser | <http://127.0.0.1:4700/admin> | <http://127.0.0.1:4800> |
| Server  | <http://127.0.0.1:4701/admin> | <http://127.0.0.1:4801> |

Configure it once in the ignored `examples/payload-sandbox/.env.local`, next to the Sanity project and token:

```bash
SANITY_DATASET_BROWSER=pss-browser
SANITY_DATASET_SERVER=pss-server
# Only when FFmpeg is not installed in /usr/bin or on a trusted PATH directory:
PAYLOAD_SANITY_FFMPEG_DIR=/path/to/ffmpeg-bin
```

Then start it with `bun run dev:dual`. A value in the process environment always wins over `.env.local`, so a one-off `SANITY_DATASET_SERVER=other bun run dev:dual` still works. `bun run dev:dual` checks the datasets and finds FFmpeg before it creates any database; the server instance receives the resolved directory and the browser instance none. For `bun run dev` with `PAYLOAD_SANITY_PROCESSING=server`, the same check runs before anything starts. To compare Worker uploads on the browser panel with internal uploads on the server panel, set `PAYLOAD_SANITY_SERVER_INTERNAL_UPLOAD=1` for `dev:dual`. Keep each dev database paired with its existing Sanity project and dataset.

Create both distinct disposable datasets in your Sanity project first. The server mode needs the matching FFmpeg and ffprobe pair described in [Native engine installation](../README.md#native-engine-installation), including the scale filter option `reset_sar`. Add `http://127.0.0.1:4700` and `http://127.0.0.1:4701` (or the exact origins you actually use) to the project's CORS origins for canvas-based previews and frame capture. Do not reuse existing application assets for these tests.

Stop the sandbox database with:

```bash
bun run db:down
```

## Optional Worker

See the [Cloudflare upload Worker example](./payload-sandbox/workers/payload-sanity-storage/README.md).

Use disposable assets and private credentials. Remove only test assets whose ownership can be established.

See the [package README](../README.md) for the public configuration contract.
