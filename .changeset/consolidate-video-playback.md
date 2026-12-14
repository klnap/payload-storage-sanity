---
'@klnap/payload-storage-sanity': minor
---

Use next-video for all interactive video playback. The package now installs next-video and player.style automatically. Background playback continues to use next-video/background-player.

Breaking change for Admin integrations. Remove `admin.videoPlayer` at plugin and collection level. Replace imports from `@klnap/payload-storage-sanity/admin/video` and `AssetUploadNextVideo` with `AssetUpload` from `@klnap/payload-storage-sanity/admin`. The `VideoPlayer` prop is removed. Regenerate the Payload import map after upgrading.

The package now installs `@sanity/client` automatically. The image URL helper accepts clients with a compatible `config()` method. Payload supplies translations. Keep the `@payloadcms/plugin-cloud-storage` peer at exactly the same version as Payload and its UI. For a pinned older Payload host, use the npm root override `"@payloadcms/plugin-cloud-storage": "$payload"` to match the host version.
