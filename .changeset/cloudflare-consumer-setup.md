---
'@klnap/payload-storage-sanity': patch
---

Initialize Cloudflare upload projects with `payload-storage-sanity init cloudflare-worker`. Simplify upload setup with application-scoped Worker names, consistent secret names, and a collision-safe first deployment using existing Wrangler authentication.

The initializer now creates an ignored, private local secrets file with a generated signing secret. First deployment uses a separate `.env.deploy` file by default, with environment-specific files for staging and production. Payload and the Worker can use separate Sanity tokens.

Use `--no-local-secrets` when local credentials come from dotenv or an external provider. Re-running init preserves the existing secret setup.

First deployment supports credentials injected by a CI runner or secret manager through `--secrets-from-env`. Ordinary Worker updates can inherit existing Cloudflare secrets.
