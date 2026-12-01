---
'@klnap/payload-storage-sanity': minor
---

Add optional browser-side video compression to the media editor. Combine it with a crop in one pass, retain audio, and validate the resulting MP4 size. If automatic poster capture fails, allow the original video to be uploaded.

Load the Mediabunny AAC encoder on demand when a decodable audio track cannot be encoded with native AAC. Existing AAC tracks can be copied without the fallback.
