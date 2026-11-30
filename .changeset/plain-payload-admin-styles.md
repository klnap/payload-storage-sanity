---
"@klnap/payload-storage-sanity": minor
---

Use plain CSS and native Payload controls in the admin. The plugin registers the stylesheet automatically. For custom integrations with an explicit CSS import, use `@klnap/payload-storage-sanity/styles/admin.css`.

Update custom admin imports to `AssetUpload`, `AssetUploadNextVideo`, and `AssetPreviewFrame` where applicable. Use the References and metadata views provided by the plugin. Regenerate the Payload import map after upgrading.
