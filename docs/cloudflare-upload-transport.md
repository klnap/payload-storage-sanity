# Cloudflare upload transport

The optional Cloudflare Worker streams admin uploads directly to Sanity.
Payload authorizes the transfer and finalizes the asset using PostgreSQL
transactions. Internal uploads remain the default. Cloudflare and custom
transports are opt-in.

## Quick Start

Run these commands from the directory containing the Payload app, including
when the app is in a monorepo. The CLI looks for `payload.config.*` there and
under `src/`.

```sh
bun add @klnap/payload-storage-sanity
bunx payload-storage-sanity init cloudflare-worker
cd workers/payload-sanity-storage
bun install
```

The generated entrypoint loads the Worker runtime from the package. Commit
the Worker source, Wrangler config, package manifest, scaffold manifest,
and the lockfile used to install the Worker. Secret files, dependency directories,
and local Wrangler state are gitignored.

The local directory defaults to `workers/payload-sanity-storage`. Use
`--dir <path>` to choose another location inside the app. Use `--name <name>`
to override the Cloudflare resource name derived from the app package name.
The two settings are independent. For multiple apps, choose distinct base names such as
`shop-cms-uploads` and `portfolio-cms-uploads`. The default environments append
`-staging` and `-production`. Keep each resulting name within 63 characters and
unique in the Cloudflare account. Repeat init preserves existing files and configuration
and refuses to overwrite an unrelated project.

Add `cloudflareTransport()` to your storage plugin configuration. Use
Payload's existing secret and database connection and set the app's public
origin as `serverURL`. This example includes a minimal upload collection.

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


Remove the `transport` option to use internal uploads.

## Local Development

- **Default local setup.** On a fresh scaffold, init creates the ignored
  `.dev.vars` with a generated signing secret and an empty token. Fill in the
  Worker's `SANITY_API_TOKEN`. Copy the value of `SANITY_UPLOAD_SECRET` into
  Payload's private environment. Repeat init never creates a replacement secret.
- **Dotenv or injected environment.** Start with
  `bunx payload-storage-sanity init cloudflare-worker --no-local-secrets`.
  Init also skips generation when either required Worker secret is already
  set in its process environment. Supply both bindings when starting Wrangler
  through your shell or a secrets manager.

With Wrangler **4.168.0**, selecting a `.dev.vars` file bypasses dotenv and
process environment values. `.dev.vars.staging` replaces the generic file
when running with `--env staging`. Supply both required bindings in the
selected file. With no selected `.dev.vars` and dotenv loading enabled
(the default), Wrangler takes the required binding names from the process
environment and fills missing values from dotenv. No need to import the
rest of the process environment with `CLOUDFLARE_INCLUDE_PROCESS_ENV`.
For an existing scaffold, keep the old file private and use
`bun run dev --env-file .env.local` to select the dotenv path explicitly
when switching to injected credentials. [Wrangler local secrets](https://developers.cloudflare.com/workers/local-development/environment-variables/).

Run `bun run dev` from the Worker directory. Set
`SANITY_UPLOAD_WORKER_URL=http://127.0.0.1:8787` in Payload and set its
`serverURL` to the app's local origin. Run the app's dev command and upload
an image or video to a test dataset. Look for the ticket request, a
`POST /sanity-storage/upload` to the Worker, and the final Payload save.
The generated dev command enables local HTTP for loopback only.

## Environment Variables

| Name | Location | Value |
| --- | --- | --- |
| `SANITY_API_TOKEN` | Payload and Worker | A credential for each service, authorized for the selected project and dataset |
| `SANITY_UPLOAD_SECRET` | Payload and Worker | Identical on both sides, at least 32 bytes, unique per app and environment |
| `SANITY_UPLOAD_WORKER_URL` | Payload | Worker origin or its full `/sanity-storage/upload` URL |
| `SANITY_PROJECT_ID`, `SANITY_DATASET` | Payload | The storage target. The Worker takes these from the signed ticket |
| `PAYLOAD_SERVER_URL` | Payload | Example name for the app's `serverURL`, reachable by the Worker |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | CI or deployment shell | Cloudflare deploy credentials, separate from Worker runtime bindings |

Use dedicated Sanity robot tokens for the Worker and Payload in deployed
environments. Keep tokens and the signing secret in runtime secrets or
private environment files. Give each service the permissions it needs for its own operations.
Infisical can provision runtime secrets without a Worker SDK.
[Sanity robot tokens](https://www.sanity.io/docs/content-lake/http-auth#robot-tokens) ·
[Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## Deployment

Deploy the Worker and Payload independently. Set the Worker HTTPS origin in
each Payload environment and give each pair a separate signing secret.
The generated Wrangler config declares both required bindings for the
default, staging, and production targets.

### First deployment from a terminal or CI

For a terminal deployment, create an ignored file from `.dev.vars.example`
with the intended environment's two Worker secrets. Use `.env.deploy.staging`
for staging, `.env.deploy.production` for production, or `.env.deploy`
for the unnamed Worker.

```sh
bunx wrangler login
bun run deploy:staging
```

Use `bun run deploy:production` or `bun run deploy` for the other targets.
Pass `--secrets-file <path>` to select a different dotenv file. If your runner
or secrets manager injects the two Worker secrets into the process, use:

```sh
bun run deploy:staging --secrets-from-env
```

For unattended first deployment, also provide `CLOUDFLARE_API_TOKEN` with
Workers Scripts Write access and `CLOUDFLARE_ACCOUNT_ID`. With an interactive
login, the CLI can infer the account when exactly one is available. The first
deployment reserves the effective Worker name via Cloudflare's create-only API
and aborts on a collision. If Wrangler fails after reservation, verify the
Worker in the dashboard and follow the printed recovery command.
[Cloudflare Worker creation](https://developers.cloudflare.com/workers/platform/infrastructure-as-code/#cloudflare-rest-api).

### Cloudflare Workers Builds

Connect the intended Git repository to the Worker you provisioned. Set the
root directory to the directory containing `wrangler.jsonc`. With the scaffold
defaults, connect the `<name>-production` Worker to the production branch and
use `bunx --no-install wrangler deploy --strict --env production` as its deploy
command. Configure the staging Worker separately with its branch and
`--env staging`. Keep the account, script names and targets consistent with
Wrangler. Configure runtime bindings in the Worker or via Secret Sync.
Build-time variables are for build commands. [Workers Builds configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/),
[Worker names and environments](https://developers.cloudflare.com/workers/ci-cd/builds/troubleshoot/#workers-name-requirement).

### GitHub Actions

After first deployment, this example updates the already provisioned
staging or production Worker. Create the corresponding repository
environments with branch restrictions and approvals as needed. Store only
the deploy credential as `CLOUDFLARE_API_TOKEN` and use an environment variable
for the Cloudflare account ID. The Worker inherits its runtime secrets
from Cloudflare.

```yaml
name: Deploy upload Worker

on:
  push:
    branches: [main, staging]
    paths:
      - 'workers/payload-sanity-storage/**'
      - '.github/workflows/deploy-upload-worker.yml'
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: upload-worker-${{ github.ref_name }}
  cancel-in-progress: false

jobs:
  deploy:
    if: github.ref_name == 'main' || github.ref_name == 'staging'
    runs-on: ubuntu-latest
    environment: ${{ github.ref_name == 'main' && 'production' || 'staging' }}
    defaults:
      run:
        working-directory: workers/payload-sanity-storage
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0
      - run: bun install --frozen-lockfile
      - run: bunx --no-install wrangler deploy --strict --env "$TARGET"
        env:
          TARGET: ${{ github.ref_name == 'main' && 'production' || 'staging' }}
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}
```

The standalone example assumes a Worker lockfile in the Worker directory.
Adapt the paths to your repo. Choose one continuous deployment system per
Worker target. [GitHub Actions path filters](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onpushpull_requestpull_request_targetpathspaths-ignore).

## Monorepo Setup

The Worker can use its own lockfile or join the repository's existing
workspace. Init checks Worker name collisions within the surrounding
workspace or, for repos without workspace metadata, within the Git repository.
For a workspace, register the Worker package and install from the directory
that owns the workspace lockfile. In CI, run
`bun install --frozen-lockfile` there, then run Wrangler from the Worker
directory. Build any workspace dependencies required by the Worker before
bundling it. With Workers Builds, keep the configured root at the Worker
and use the build command to run the workspace install from its actual root.

For example, if the Payload app lives in `apps/cms` and the Worker consumes a
local `packages/upload-runtime` package, include the following repo-relative
paths. Use the actual dependency roots and shared build files from your repo.

| Change to watch | GitHub Actions example | Workers Builds example |
| --- | --- | --- |
| Worker package and configuration | `apps/cms/workers/payload-sanity-storage/**` | `apps/cms/workers/payload-sanity-storage/*` |
| Workspace package the Worker bundles | `packages/upload-runtime/**` | `packages/upload-runtime/*` |
| Workspace dependencies and settings | `bun.lock`, `package.json`, `bunfig.toml` | `bun.lock`, `package.json`, `bunfig.toml` |
| CI workflow, if used | `.github/workflows/deploy-upload-worker.yml` | — |

A Payload-only source edit falls outside these filters. A change to a shared
lockfile triggers the Worker build because its resolved dependencies can
change. Workers Builds and GitHub apply different glob rules and can bypass
or limit path filtering for very large pushes. [Workers Builds watch paths](https://developers.cloudflare.com/workers/ci-cd/builds/build-watch-paths/).

## Infisical Integration

1. Set one source signing secret per environment. Make it available to both
   service-specific secret paths. Keep each service's `SANITY_API_TOKEN` in its
   own path, and scope the two syncs to the keys each target requires.
2. Provision the Worker using the first-deploy flow. For ongoing updates,
   configure an Infisical **Cloudflare Workers** Secret Sync to the exact
   account and Worker script. This sync targets Worker bindings.
3. Configure a separate Secret Sync to your Payload host, scoped to the
   corresponding app environment. If the host has no native integration,
   inject the values through your deployment runner and the host's runtime
   configuration. Verify both syncs and activate the updated Payload
   environment before testing an upload.

[Infisical Cloudflare Workers sync](https://infisical.com/docs/integrations/secret-syncs/cloudflare-workers),
[Infisical sync destinations](https://infisical.com/docs/integrations/secret-syncs/overview).

## Secret Rotation

The protocol uses one active signing secret per integration. For an in-place
rotation, pause new upload ticket issuance and let transfers and document
saves finish. Previously issued tickets expire after five minutes. Wait
for any already claimed transfers to finish too. Update both destinations
from the same new value, verify that Payload and the Worker are serving it,
then reopen uploads. Start a new upload to get a fresh ticket. If you roll
back, restore the same value on both sides.

Secret Syncs run independently. When bringing a deployed integration under
Secret Sync, seed the first sync with the current shared secret. Schedule
the signing secret change separately so a sync cannot rotate one side
while active uploads still depend on the old value.

Rotate dedicated Sanity tokens independently. Update the service that uses
the token, verify its access, then revoke the old token.

## Worker Updates

From the Worker directory, use
`bunx --no-install wrangler deploy --strict --env staging` for an existing
staging Worker you control. Use `--env production` for production or omit
`--env` for the unnamed Worker. Required bindings are inherited from
Cloudflare on an ordinary code deploy.

For a generated standalone Worker, update the package in the Worker
directory and commit its updated lockfile before deploying.

```sh
bun add --exact '@klnap/payload-storage-sanity@<version>'
bunx --no-install wrangler deploy --strict --env staging
```

Replace `<version>` with the intended published version. In a workspace
using `workspace:*`, build the local package before running Wrangler.
Re-running init preserves the package and Wrangler config. It does not update
the Worker's dependency or deploy new code.

The current Worker accepts upload protocol v1 and v2. The current Cloudflare
transport issues v2 tickets. When upgrading across a protocol change, deploy
the compatible Worker first and verify it against the current Payload
deployment. Then update Payload. Keep the Worker compatible with both app
versions during the rollout and rollback window. Claims and receipts must
match the version on the ticket. If multiple Payload releases share the
same claim URL during a protocol change, drain existing uploads before
cutover or route each app release to its matching claim endpoint. Routine
updates within the same protocol version can deploy independently.

To change the project or dataset, update the target in Payload and verify
both tokens authorize that target. The Worker reads the new target from
new signed tickets. Existing assets stay in their original dataset. If the
credential cannot cover both targets during the switch, use a dedicated
Worker for the new target and cut over together with the Payload config.

To upgrade an old scaffold, preserve its Worker identity and update the
package in each application. Adopt the current `SANITY_API_TOKEN` and
`SANITY_UPLOAD_SECRET` binding names before the corresponding rollout.
The Worker runtime still recognizes the original `SANITY_TOKEN` and
`UPLOAD_TRANSPORT_SECRET` bindings. Re-running init preserves the scaffold.

## Limits and troubleshooting

- Set `maxSizeBytes` on `cloudflareTransport()` in Payload to lower or raise
  the default transfer ceiling within the supported range. Payload also
  applies the collection's media limits. [Transport and service limits](./upload-transports.md#limits)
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
- A ticket can start an upload for five minutes. Payload allows 15 additional
  minutes for transfers with a durable claim to finish and finalize. A late
  transfer still requires the original signed receipt, matching claim, and
  current authorization. An expired ticket cannot start another transfer.
- A failed transfer can consume its claim. Retry the upload with a fresh
  ticket. An asset already accepted by Sanity can remain unlinked if
  finalization fails. Automatic lifecycle cleanup only covers assets whose
  ownership was persisted in Payload; it does not sweep unlinked Sanity assets.


Upload claim and finalization records remain in Payload's hidden session
collection. Plan retention for this collection on busy installations. Keep
records throughout the admission and completion windows so replay protection
and retry behavior remain intact. Deleting a session record does not delete
the associated Sanity asset.
