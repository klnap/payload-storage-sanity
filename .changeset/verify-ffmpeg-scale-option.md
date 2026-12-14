---
'@klnap/payload-storage-sanity': patch
---

Verify at startup that the configured FFmpeg supports the `reset_sar` option of the scale filter that server video processing uses, instead of failing on the first video operation. Server video processing requires FFmpeg and ffprobe with the required codecs, protocols, and filters. FFmpeg 8.0 or newer is recommended. The scale filter must support reset_sar. FFmpeg 8.1 has been verified in integration tests.
