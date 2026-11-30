# Asset storage

The package stores assets in Sanity and makes them available through Payload upload collections.

**Asset** is the normalized frontend representation of an image, video, audio file, or other file.
Its identity is independent of the upload collection name.

**Sanity snapshot** is the provider's asset document stored at `sanity.asset` or
`poster.sanity.asset` in the native Payload upload document.

**Poster** is the image associated with a video. Its frame timestamp stays in the native
Payload document, and the poster uses the video's focal point.
