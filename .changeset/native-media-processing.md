---
'@klnap/payload-storage-sanity': minor
---

Add opt-in server processing for images and video in the existing Payload application. Sharp prepares images and an administrator-provisioned FFmpeg and ffprobe prepare video. Choose browser or server per media type through `processing`; browser processing remains the default.

Import `sanityStorage` from `@klnap/payload-storage-sanity/server` to use server processing. It finalizes validated media through the existing upload and asset lifecycle, and the portable root entrypoint keeps working without Sharp or FFmpeg. The package now exports the `ProcessingMode` and `ProcessingOptions` types.

Server processing keeps its state in the upload session collection. The collection gains a `processing` kind and indexed `assetId`, `processingSourceAssetId` and `processingPosterAssetId` fields. Existing PostgreSQL installations using an external upload transport must generate, review and apply the Payload database migration before deploying, even if they continue using browser processing. Asset cleanup now keeps assets that an active processing session still references.
