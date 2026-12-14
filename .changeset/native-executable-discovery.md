---
'@klnap/payload-storage-sanity': patch
---

Find FFmpeg and ffprobe for server video processing without configuration: `/usr/bin` first, then the `PATH` directories that only the administrator can change. `PAYLOAD_SANITY_FFMPEG_DIR` remains the override, and an invalid value now stops startup instead of being ignored. Startup errors name the processing mode, the missing executable or unmet capability, and how to correct it. Browser processing, server image processing and the upload transports never require FFmpeg.
