---
'@klnap/payload-storage-sanity': patch
---

Verify at startup that the configured FFmpeg supports the `reset_sar` option of the scale filter that server video processing uses, instead of failing on the first video operation.
