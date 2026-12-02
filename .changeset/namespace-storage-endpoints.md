---
'@klnap/payload-storage-sanity': minor
---

Breaking: mount all plugin-owned REST endpoints under `/sanity-storage` within Payload's configured `routes.api`. Update direct callers and Sanity webhook URLs, and remove `sync.basePath`, `sync.webhook.path`, and `sync.reconcile.path`. The built-in Cloudflare Worker accepts uploads at `/sanity-storage/upload`. Upgrade the Worker and Payload plugin together and request fresh tickets for in-flight uploads. Custom transport URLs and native Payload collection endpoints are unchanged.
