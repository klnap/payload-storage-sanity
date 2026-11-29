---
'@klnap/payload-storage-sanity': patch
---

Use Cloudflare's paginated Workers Scripts search API in the generated deploy guard, return a stable error when Sanity responds with an untrusted asset document, and reject configurations that combine `upload.transport` with an active sync webhook and `sync.onDeleted: 'delete'` because direct transfers cannot be fenced by the Payload transaction.
