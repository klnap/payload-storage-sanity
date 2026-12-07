---
'@klnap/payload-storage-sanity': minor
---

Add opt-in server processing for images and video in the existing Payload application. Sharp prepares images and an administrator-provisioned FFmpeg and ffprobe prepare video. Choose browser or server per media type through `processing`; browser processing remains the default.

Import `sanityStorage` from `@klnap/payload-storage-sanity/server` to use server processing. It finalizes validated media through the existing upload and asset lifecycle, and the portable root entrypoint keeps working without Sharp or FFmpeg. The package now exports the `ProcessingMode` and `ProcessingOptions` types.
