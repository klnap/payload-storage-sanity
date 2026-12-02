---
"@klnap/payload-storage-sanity": minor
---

Use `Asset` for normalized populated relationships, with MIME-specific `ImageAsset`, `VideoAsset`, `AudioAsset`, and `FileAsset` types. Replace the former `consumer` preset with `default`. The normalized contract uses Payload's native fields, persists known video dimensions, classifies assets from stored MIME types, and exposes poster presentation data without provider snapshots or frame timestamps.

Upgrade existing PostgreSQL databases with the [native asset fields migration](https://github.com/klnap/payload-storage-sanity/blob/main/docs/migrations/postgres-upgrade.md) before applying the new Payload schema. It backfills native dimensions and migrates posters across live documents and versions.
