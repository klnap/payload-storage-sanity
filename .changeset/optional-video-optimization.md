---
"@klnap/payload-storage-sanity": minor
---

Prepare new and replacement videos in the Payload admin using the `1440p` preset by default in full storage mode. Set `optimization: false` or `optimization: { video: false }` to keep original uploads. Choose `720p`, `1080p`, `1440p`, preset overrides, or custom limits through `optimization.video`. This replaces `admin.videoOptimization` and removes encoder settings from the editor.

Keep compliant originals, remux compatible tracks as needed, and combine physical crops with optimization in one transcode. Save uploads the prepared Fast Start MP4 and matching poster through the configured transport.
