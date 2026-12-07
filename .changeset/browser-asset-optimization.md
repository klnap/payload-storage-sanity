---
"@klnap/payload-storage-sanity": minor
---

Prepare new and replacement images and videos in the Payload admin by default in full storage mode. Supported photos fit a 4096 px long edge when resizing is needed. Video uses 1920 × 1080 bounds in either orientation, up to 60 FPS and adaptive bitrate.

Override individual values directly under `optimization.image` and `optimization.video`. Set either to `false` to keep originals of that type, or set `optimization: false` to disable both. Keep compliant files, combine crop and preparation in one encode, and send the resulting bytes through the configured transport.

Use operation-specific media preparation, preserve accepted originals when optional processing is unavailable, protect meaningful tracks, and report editing progress through native Payload toasts.
