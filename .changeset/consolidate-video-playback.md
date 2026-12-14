---
'@klnap/payload-storage-sanity': minor
---

Use next-video for all interactive video playback. The package now installs next-video and player.style automatically. Background playback continues to use next-video/background-player.

Breaking change for Admin integrations. Remove `admin.videoPlayer` at plugin and collection level. Replace imports from `@klnap/payload-storage-sanity/admin/video` and `AssetUploadNextVideo` with `AssetUpload` from `@klnap/payload-storage-sanity/admin`. The `VideoPlayer` prop is removed. Regenerate the Payload import map after upgrading.
