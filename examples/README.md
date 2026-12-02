# Examples

The Payload sandbox and Next.js consumer run together. The sandbox uses PostgreSQL, an upload collection, drafts and media relationships; the consumer reads the sandbox's `Frontend Playground` global.

Requirements: Bun 1.4.5, a supported Node.js version, Docker and a disposable Sanity project for uploads. From the package root:

```sh
bun install
bun run dev
```

Open Payload Admin at <http://127.0.0.1:4700/admin> and the Next.js consumer at <http://127.0.0.1:4800>. Configure `SANITY_PROJECT_ID`, `SANITY_DATASET` and `SANITY_API_TOKEN` in `examples/payload-sandbox/.env.local`; keep the token private. Video playback depends on browser codec support. Stop the processes with Ctrl+C; PostgreSQL remains running. Use `bun run db:down` to stop the sandbox database.

## Optional upload Worker

The Worker example is in `payload-sandbox/workers/payload-sanity-storage`. It uses the package upload protocol; Payload authorizes uploads and finalizes media records. Configure a private Sanity write token and a separate `SANITY_UPLOAD_SECRET` for both Payload and Wrangler. Run `bun run dev` from the Worker directory and set `SANITY_UPLOAD_WORKER_URL=http://127.0.0.1:8787` in the Payload environment. Neither secret belongs in browser configuration.

Local Wrangler/workerd execution is not hosted Cloudflare verification. A hosted deployment requires a disposable account and explicit authorization. Uploads remain in Sanity after manual use; remove only assets you can identify as yours.
