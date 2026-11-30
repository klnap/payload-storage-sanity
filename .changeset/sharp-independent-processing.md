---
'@klnap/payload-storage-sanity': minor
---

Add Sharp-independent browser image cropping and opt-in physical video cropping with Mediabunny and WebCodecs. Support physical API cropping of existing Sanity images on PostgreSQL hosts without Sharp through the Sanity CDN and the usual Payload upload lifecycle. Reject unsupported API byte transformations without Sharp, and fail early for Sharp-only collection upload options in that configuration.
