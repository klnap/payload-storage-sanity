---
'@klnap/payload-storage-sanity': patch
---

Treat unsupported automatic image transformations as a safe original-file fallback while preserving explicit crop failures and upload limits.

Resize supported JPEG, PNG and WebP files with ICC or descriptive metadata while preserving displayed geometry and transparency. Drop obsolete metadata reconstruction and use the prepared file for either upload transport. Admin crops run through the selected engine. The default image long edge is 3840 pixels. JPEG and WebP resize use Canvas quality 0.92 or the Sharp encoder default. An explicit `optimization.image.quality` override still applies. Native JPEG preparation checks up to 60 million input pixels while keeping existing byte and concurrency limits.

Keep compatible videos at their original bitrate when they fit the geometry and frame rate policy. Use adaptive bitrate for required encoding and preserve an explicit bitrate override.

Use stored original bytes when validating external image uploads and when preparing staged images in server mode. Keep Admin upload previews available during server rendering.

Record replaced external processing sources in the existing post-commit cleanup outbox when the final asset is saved. The existing claim grace period and reference checks still apply.

Apply configured video resizing, frame rate and bitrate requirements when removing audio in either engine. Keep video stream copying for compatible audio-only edits.

Keep media preparation attached while Payload refreshes its form serializer during a save.
