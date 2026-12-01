# payload-sanity-storage

A small Cloudflare Worker entry project for Payload Storage Sanity. Runtime code comes from the published package.

## Sandbox development

Run `bun run dev:worker` from the sandbox directory. The launcher copies the token and shared
secret from the sandbox's ignored `.env.local` into this Worker's ignored `.dev.vars`. This Worker
imports the repository's built plugin through its Bun workspace dependency. See the
[sandbox guide](../../README.md#verify-cloudflare-uploads-locally).

## Configure and deploy

1. Install dependencies with `bun install`.
2. Run `bunx wrangler whoami` and choose the intended account.
3. Set its account ID in `wrangler.jsonc` as `account_id`.
4. For local development, put `SANITY_TOKEN` and `UPLOAD_TRANSPORT_SECRET` in `.dev.vars`.
5. Deploy through `bun run deploy`, which checks the configured account before deployment.

`bun run dev` enables HTTP only for loopback Payload endpoints used by local development. This override is not included in deploy commands.
The Worker accepts uploads at `/sanity-storage/upload`. Set `workerUrl` in `cloudflareTransport()` to the Worker origin or this full URL.
Set `SANITY_TOKEN` and `UPLOAD_TRANSPORT_SECRET` as Wrangler secrets for every deployed environment.
The pre-deploy guard uses Wrangler's native login to deploy and CLOUDFLARE_API_TOKEN with read-only Workers Scripts permission to check the configured account.
It checks every page of the account-scoped Workers Scripts API and requires interactive exact-name confirmation when no script exists.
A detected script is never adopted, overwritten, renamed, or deployed over. Resolve a conflict with the account owner,
or choose a new `--name` and initialize a separate project. If initialization stopped midway, inspect the manifest and files;
remove only the incomplete generated project after confirming it contains no user data, then rerun init.

Wrangler environments use distinct names: the base Worker, `-staging`, and `-production`.
Use `bun run deploy:staging` or `bun run deploy:production` for environment deployments; these run the same name guard.
The check and deployment are not atomic. Another actor can create the name after the check and before deployment.
