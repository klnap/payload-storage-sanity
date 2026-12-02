# Payload Sanity upload Worker

Optional Cloudflare Worker transport example. It uses the package upload protocol; Payload authorizes uploads and finalizes media records. The Worker does not replace Payload access control.

Install workspace dependencies with `bun install`. Configure a private Sanity write token and a separate shared `SANITY_UPLOAD_SECRET` for Payload and Wrangler. Run `bun run dev` with Wrangler locally and set `SANITY_UPLOAD_WORKER_URL=http://127.0.0.1:8787` in the Payload environment. Never expose either secret to browser bundles.

A hosted deployment requires a disposable Cloudflare account and explicit authorization. Local workerd behavior does not prove hosted Worker behavior. See the package's upload transport implementation and Cloudflare's current limits before selecting this transport.
