# Cloudflare upload transport

Run Payload on PostgreSQL with transactions enabled. The optional Worker streams
editor uploads to the Sanity Content Lake Assets API, and Payload authorizes and
finalizes them. Internal uploads are the default.

## 1. Initialize

Run from the Payload application directory, including when the app is in a
monorepo. The CLI looks for `payload.config.*` there and under `src/`.

```sh
bun add @klnap/payload-storage-sanity
bunx payload-storage-sanity init cloudflare-worker
cd workers/payload-sanity-storage
bun install
```

The generated entrypoint imports the published Worker implementation. The
Worker name comes from the application's `package.json` name. The CLI prints
the name and remaining commands. Use `--name` or `--dir` to choose another
name or directory before initializing. Re-running init preserves the existing
name and files, including customized and older scaffolds.

## 2. Configure secrets

Init creates a gitignored `.dev.vars` in the Worker directory with a random
`SANITY_UPLOAD_SECRET` and an empty `SANITY_API_TOKEN`. It never overwrites
existing secrets or regenerates them on repeat init. Use
`init cloudflare-worker --no-local-secrets` for dotenv or an external secret
source. Init also skips generation when either required Worker secret is
already present in the process environment.

Set `SANITY_API_TOKEN` to the Worker's Sanity write token. Copy only the
`SANITY_UPLOAD_SECRET` value to the app's private environment. Both sides
use the same variable names, and each can have its own Sanity token.
Use dedicated robot tokens for Payload and the Worker in deployed
environments. Keep both environment files gitignored.
[Sanity robot tokens](https://www.sanity.io/docs/content-lake/http-auth#robot-tokens).

## 3. Run locally or deploy

For local development, run the Worker from its directory.

```sh
bun run dev
```

Use `SANITY_UPLOAD_WORKER_URL=http://127.0.0.1:8787` in Payload. Payload's
`serverURL` must point to the running app, for example
`http://127.0.0.1:3000`. Use a disposable Sanity dataset for local testing.
The development script permits HTTP on loopback only.

For the first deployment, create the ignored `.env.deploy` using
`.dev.vars.example` as a template. Set the Worker's deployment
`SANITY_API_TOKEN` and a fresh `SANITY_UPLOAD_SECRET`. Set the same
signing secret in the corresponding Payload environment. The local
`.dev.vars` stays on your machine. Run these commands from the Worker
directory.

```sh
bunx wrangler login
bun run deploy
```

Use the HTTPS Worker origin printed by Wrangler as
`SANITY_UPLOAD_WORKER_URL`. Wrangler may prompt to register a `workers.dev`
subdomain on a new account. If the Wrangler login can access multiple
accounts, use `bunx wrangler whoami` to identify the intended account and
set `CLOUDFLARE_ACCOUNT_ID` in the deployment shell. A real `account_id`
in Wrangler configuration can also select the account.

## 4. Enable it in Payload and upload

For an existing app, add the transport to the storage plugin and ensure
`serverURL` is set. This example includes the minimal collections for an
otherwise empty Payload app. Use its existing PostgreSQL connection and app
secret. In deployment, `PAYLOAD_SERVER_URL` must be the HTTPS origin reachable
from the Worker.

```ts
import { sanityStorage } from '@klnap/payload-storage-sanity'
import { cloudflareTransport } from '@klnap/payload-storage-sanity/cloudflare-transport'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { buildConfig } from 'payload'

export default buildConfig({
  secret: process.env.PAYLOAD_SECRET!,
  serverURL: process.env.PAYLOAD_SERVER_URL!,
  db: postgresAdapter({ pool: { connectionString: process.env.DATABASE_URL! } }),
  admin: { user: 'users' },
  collections: [
    { slug: 'users', auth: true, fields: [] },
    { slug: 'media', upload: true, fields: [] },
  ],
  plugins: [
    sanityStorage({
      projectId: process.env.SANITY_PROJECT_ID!,
      dataset: process.env.SANITY_DATASET!,
      token: process.env.SANITY_API_TOKEN!,
      collections: { media: true },
      upload: {
        transport: cloudflareTransport({
          workerUrl: process.env.SANITY_UPLOAD_WORKER_URL!,
          secret: process.env.SANITY_UPLOAD_SECRET!,
        }),
      },
    }),
  ],
})
```

Run `bun run dev` from the Payload application directory and save a JPEG or MP4
in the admin. Look for an upload ticket,
a `POST /sanity-storage/upload` to the Worker, and the final Payload save.
The Worker confirms the signed ticket with Payload before streaming the file
and returns a signed receipt. Payload verifies the receipt and asset and
commits the document. Remove the `transport` option to use internal uploads.

## Environment variables

| Name | Location | Value |
| --- | --- | --- |
| `SANITY_API_TOKEN` | Payload and Worker | Sanity credential for each service, authorized for the selected project and dataset |
| `SANITY_UPLOAD_SECRET` | Payload and Worker | Same secret in both places, at least 32 bytes, unique per app and environment |
| `SANITY_UPLOAD_WORKER_URL` | Payload only | Worker origin or its full `/sanity-storage/upload` URL |
| `SANITY_PROJECT_ID`, `SANITY_DATASET` | Payload only | Existing Sanity configuration |
| `PAYLOAD_SERVER_URL` | Payload only | Example variable used for Payload's `serverURL` |
| `CLOUDFLARE_ACCOUNT_ID` | Deploy shell, if needed | Selects the account when Wrangler identity is ambiguous |

The ticket binds the project, dataset, collection, operation, claim URL and
transfer limits. The Worker builds the upstream URL on Sanity's fixed API
domain and validates the signed request. The Sanity tokens and shared signing
secret stay on the servers. The Worker uses the package's pinned Assets API
version independently of the Payload client version.

## Environments, updates and rotation

- For a separate staging or production Worker, create `.env.deploy.staging` or
  `.env.deploy.production`, give it a dedicated shared secret, and use
  `bun run deploy:staging` or `bun run deploy:production`. Wrangler gives
  the named environments distinct Worker names. Deploy only the environments
  you use and point each Payload environment to the matching Worker.
- The first-deploy command uses the existing Wrangler credentials to create
  the exact Worker name with Cloudflare's create-only API, then deploys with
  Wrangler. Creation fails for an occupied name. If creation succeeds and
  Wrangler fails, the reserved Worker can remain in the account. Verify that
  resource in the dashboard and use the exact retry command printed by the CLI.
  It includes the same account, name, environment and secrets file so that the
  first version receives both required secrets. Use `--secrets-file <path>`
  to select a different deployment file. Wrangler declares both secrets
  under `secrets.required` in the generated config. The create-only endpoint is
  currently designated beta by Cloudflare.
  [Cloudflare Worker creation](https://developers.cloudflare.com/workers/platform/infrastructure-as-code/#cloudflare-rest-api).
- To update a Worker you have confirmed you own, use native Wrangler from its
  directory. For example, `bunx wrangler deploy --strict --env staging`.
  Omit `--env` for the default Worker. Existing secrets survive a code update.
- To rotate secrets, update the ignored secrets file and deploy the verified
  Worker with `bunx wrangler deploy --strict --secrets-file .env.deploy`.
  Append `--env staging` and use the matching file to rotate staging. Update
  the server-side secret in Payload in the same maintenance window. Issue
  fresh tickets after the change. Rotate a dedicated Sanity token only on the
  service that uses it. If you reuse a token, update both services before
  revoking it.
- To change projects or datasets, update Payload's target and ensure the
  tokens for Payload and the Worker are authorized there. The Worker takes
  the target from new tickets. Use another Worker and distinct credentials
  for an independent tenant or environment.
- Existing Worker projects can upgrade in place. Keep their Worker name, update
  the package in both applications, rename `SANITY_TOKEN` to `SANITY_API_TOKEN`
  and `UPLOAD_TRANSPORT_SECRET` to `SANITY_UPLOAD_SECRET` in the secrets file,
  and deploy the verified Worker with Wrangler. Older binding names still
  work with the upgraded runtime. Re-running init preserves the existing
  project and does not migrate it.

## Limits and troubleshooting

- The transport defaults to **50 MiB** and supports up to **100 MB**
  (100,000,000 bytes), subject to Sanity and Cloudflare limits. Set
  `maxSizeBytes` on `cloudflareTransport()` in Payload if you need to change
  its transfer ceiling. Payload signs and applies its configured media limits.
  Cloudflare's Free plan also limits request count and CPU time.
  [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) ·
  [Sanity Content Lake limits](https://www.sanity.io/docs/content-lake/technical-limits).
- The large file goes from the browser to the Worker, bypassing the hosting
  provider's Payload request body limit. The regular REST and Local API upload
  paths still use Payload, as do certain server-side editor tasks. The admin
  toast shows bytes transferred from the browser, then `Saving…` while the
  save completes.
- `401` from the Worker usually means an expired ticket, inconsistent shared
  secrets or a Worker URL mismatch. Use the direct Worker endpoint and retry
  with a fresh ticket. A configuration error for missing Worker secrets returns
  `503`. Ordinary browsing of the Worker's root returns `404`.
- If a claim cannot be confirmed, check that Payload's `serverURL` is reachable
  by the Worker at its configured API route. A hosting access gate can block
  the Worker's server-to-server request.
- A failed transfer can consume its claim. Retry the upload with a fresh
  ticket. An asset already accepted by Sanity can remain unlinked if
  finalization fails. The package does not delete it automatically.
