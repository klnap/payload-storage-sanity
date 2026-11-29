---
'@klnap/payload-storage-sanity': patch
---

Make external poster persistence and replay records atomic, serialize video version restores with poster writes, and fail closed when Sanity synchronization receives malformed or cross-tenant asset events. Sync now hydrates Sanity file assets as well as images.
