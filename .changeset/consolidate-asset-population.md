---
"@klnap/payload-storage-sanity": minor
---

Use `Asset` for normalized populated relationships, with MIME-specific `ImageAsset`, `VideoAsset`, `AudioAsset`, and `FileAsset` types. Replace the former `consumer` preset with `default`. The normalized contract uses Payload's native fields and exposes poster presentation data without provider snapshots or frame timestamps.

The native media field layout changes dimensions and poster representation across live documents and versions.
