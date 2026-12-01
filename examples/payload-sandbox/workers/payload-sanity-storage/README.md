# payload-sanity-storage

This Worker imports the upload runtime from the published Payload Storage Sanity package.

## Run locally

```sh
bun install
bun -e 'import { randomBytes } from "node:crypto"; import { writeFileSync } from "node:fs"; writeFileSync(".dev.vars", "SANITY_API_TOKEN=\nSANITY_UPLOAD_SECRET=" + randomBytes(32).toString("hex") + "\n", { flag: "wx", mode: 0o600 })'
```

Set `SANITY_API_TOKEN` in the ignored `.dev.vars` file to the write token you already use in Payload.
Copy the generated `SANITY_UPLOAD_SECRET` from that file into the private Payload environment.
Run `bun run dev` and set `SANITY_UPLOAD_WORKER_URL=http://127.0.0.1:8787` in Payload.

## First deployment

Run `bunx wrangler login` and `bun run deploy` from this directory. The deploy command uses
the same Wrangler account and credentials to reserve the name and deploy. Cloudflare rejects an occupied name.
If Wrangler lists multiple accounts, set `CLOUDFLARE_ACCOUNT_ID` to the intended account ID.
Set `SANITY_UPLOAD_WORKER_URL` in Payload to the HTTPS origin printed by Wrangler.

## Enable it in Payload

```ts
import { cloudflareTransport } from "@klnap/payload-storage-sanity/cloudflare-transport"

// In your existing sanityStorage({...}) config:
upload: {
  transport: cloudflareTransport({
    workerUrl: process.env.SANITY_UPLOAD_WORKER_URL!,
    secret: process.env.SANITY_UPLOAD_SECRET!,
  }),
},
```

The Worker accepts uploads at `/sanity-storage/upload`.
Payload also needs its own reachable `serverURL` so the Worker can claim each upload.
Use a distinct secrets file per environment, such as `.dev.vars.staging` with `bun run deploy:staging`.
See the [Cloudflare setup guide](https://github.com/klnap/payload-storage-sanity/blob/main/docs/cloudflare-upload-transport.md)
for updates, rotation, and troubleshooting.
