# Asset optimization

In full storage mode, the Payload admin prepares new and replacement images and videos in the
editor's browser. The stored file is the result of that preparation, so it may differ from the
file selected on the user's device. Previously saved assets are processed only when the editor
explicitly transforms them. Audio, documents, and other files keep the bytes supplied by the caller.

## Images

In `full` storage mode, new and replacement photos uploaded through the plugin's Payload admin
are limited to **4096 px on the long edge**. That gives a Full HD-wide container enough pixels for
a 2× display, with room for responsive gallery and portfolio layouts. The browser preserves
proportions and keeps source bytes at or below the limit unchanged. For example, a 6000 × 4000 photo
becomes 4096 × 2731, and its portrait counterpart becomes 2731 × 4096. An 8000 × 8000 photo becomes
4096 × 4096.

Override the image limit with `optimization: { image: { maxLongEdge: 6000 } }`. For archives or
master files, raise the limit or disable image preparation through the opt-out below.

**Resizing replaces the full-resolution image for this upload.** The browser encodes the result in
the same format with quality set to 100% where the encoder accepts a quality setting. For JPEG and
WebP this can still use lossy encoding. Quality and file size depend on the input and browser.
Sanity's Image CDN uses the stored result to produce the smaller sizes, formats and quality levels
requested by the frontend. Payload generates no additional image variants for this feature.
[Sanity image pipeline and asset CDN](https://www.sanity.io/docs/content-lake/assets#image-pipeline-and-asset-cdn)

The browser worker prepares supported sRGB JPEG, PNG and WebP files while retaining transparency,
interpreting JPEG Exif orientation and preserving metadata it can safely carry forward. This includes
supported JPEG Exif and comment segments and standard PNG text tags such as copyright. The worker
keeps animated or metadata-bearing supported files within the limit byte for byte. SVG and GIF always
retain the submitted bytes during automatic preparation. Oversized APNG or animated WebP and
required transformations with unsupported profiles, bit depths, metadata or raster formats fail
with a diagnostic before upload. For example, a custom ICC profile or embedded preview that cannot
be kept correctly requires another source or an explicit opt-out. Available decoding and encoding
depend on the browser.

Image processing is bounded to 50 MiB and 64 megapixels at input and 100 MB at output. Lower upload
and hosting limits apply. A crop on a newly selected image with optimization active crops and
resizes together. Apply Changes stages that result and remaps the focal point. Save prepares any
remaining new image and submits it using the configured transport. Poster, focal point and metadata
edits on saved assets leave their media bytes in place. Explicit crops on persisted images continue
through the configured image crop path.

## Video

In `full` storage mode, new and replacement video files uploaded through the plugin's Payload admin
use these defaults. Compliant files keep the submitted bytes unchanged.

| Video option | Default |
| --- | ---: |
| `maxLongEdge` | 1920 px |
| `maxShortEdge` | 1080 px |
| `maxFrameRate` | 60 FPS |
| `bitrate` | Adaptive, with 4 Mbps at 30 FPS and 6 Mbps at 60 FPS for 1920 × 1080 |
| `removeAudio` | `false` |

Full HD is the default upper bound for short product clips, hero videos, portfolios, galleries
and promos. It keeps detail suited to typical web layouts. A lower pixel count than 1440p or 4K
reduces the work per output frame and allows a lower bitrate for storage and delivery. A 60 FPS
source can retain its smooth motion. Smaller sources stay at their native resolution when they
meet the policy. Portrait video uses the same long- and short-edge bounds, and square video fits
within 1080 × 1080. Downscaling preserves proportions, subject to even-pixel rounding.
[web.dev video performance](https://web.dev/learn/performance/video-performance) ·
[HTTP Archive video page weight](https://almanac.httparchive.org/en/2025/page-weight#video-bytes)

Shopify accepts product video uploads up to 4K and offers adaptive playback tiers through 1080p.
That illustrates the distinction between source and delivery resolution. This plugin prepares one
MP4 for Content Lake file delivery. Projects that need adaptive playback and multiple renditions
can use dedicated streaming, such as Sanity Media Library's video service.
[Shopify product videos](https://help.shopify.com/en/manual/products/product-media/product-media-types#videos) ·
[Sanity Media Library video](https://www.sanity.io/docs/media-library/working-with-video)

## Configuration

Omit `optimization` or pass `{}` to use both defaults in full storage mode. Set
`optimization: false` to disable both, or set `image: false` or `video: false` within the object
to disable a single type. Explicit crops and upload limits still apply. The image edge and video
bitrate take positive integers. Video edges take integers of at least two pixels. The frame-rate
limit takes a positive finite number, and audio removal takes a boolean. Unspecified values
retain their defaults.

For example, raise both video bounds to allow 1440p at up to 60 FPS:

```ts
import type { AssetOptimizationOptions } from '@klnap/payload-storage-sanity'

export const optimization = {
  video: {
    maxLongEdge: 2560,
    maxShortEdge: 1440,
    maxFrameRate: 60,
  },
} satisfies AssetOptimizationOptions
```

Pass this object as `sanityStorage({ ..., optimization })`.

For UHD 4K use `maxLongEdge: 3840` and `maxShortEdge: 2160`, subject to browser codec and
resource limits. Adaptive bitrate uses the planned output pixel count and frame rate, including
outputs above Full HD when the configuration allows them.

## Video processing and compatibility

Video is prepared as H.264 in MP4 with variable bitrate. Compatible AAC tracks are copied.
Audio that needs conversion uses AAC, with a 192 kbps target for stereo. Audio removal requires
`removeAudio: true`. The default bitrate target scales with the output pixel count and frame rate.
Set `video.bitrate` in bits per second to supply an explicit target. The measured input bitrate
caps that target. Reducing the frame size or FPS of compatible video lowers the cap further. Frames below the
limit retain their timing, including fractional and variable frame rates. Above the limit, excess
frames are dropped, so the resulting rate can be lower than the cap. Higher FPS can require more bits
to preserve detail. File size depends on the clip duration, complexity, encoder, audio and container
overhead. The target bitrate is a planning input and cannot guarantee visual quality or compression.
If a compatible video grows during automatic re-encoding, Save reports an error. Crop and codec
conversion may require a larger output.

A compliant MP4 is kept byte for byte. The worker copies encoded tracks when a change only requires a new
container or MP4 layout. Fast Start puts the metadata needed to initialize playback ahead of the media
bytes, helping progressive playback begin earlier. Physical crop and optimization both produce that
layout. Applying a crop combines it with the configured policy in one pass.

**Apply Changes** stages crop and poster edits in the browser. **Save** prepares a newly selected file
when needed and submits the actual result through the existing internal, Cloudflare Worker or custom
transport. Changing the poster, focal point or document metadata alone keeps the video bytes.
A failed upload can reuse a prepared result while its source is still selected. Cancelling during
processing stops the local operation. Saving again retries it.

The worker uses Mediabunny and the editor's WebCodecs implementation. SDR H.264 and HEVC in
MP4 or QuickTime MOV can be processed when the actual codec profile is supported by the browser
and device. HDR, Dolby Vision, wide-gamut inputs and HEVC bit depths the browser pipeline cannot safely
transform require a compatible SDR export. Files can also be rejected if extra tracks cannot be
preserved, or if the browser lacks a decoder or encoder for a retained track. Codec support and
hardware availability vary by device. A policy-compliant source file can be preserved without a decoder.
[Mediabunny codec support](https://mediabunny.dev/guide/supported-formats-and-codecs) ·
[Mediabunny MP4 output and Fast Start](https://mediabunny.dev/guide/output-formats)

The browser reads sources up to 1 GiB and prepares outputs up to 100 MB, subject to lower collection
and transport limits and device constraints. Source frames up to approximately 4K and recordings up
to 30 minutes are eligible for processing. The service and transport caps apply separately to
the resulting upload. [Upload limits](./upload-transports.md#limits)

Content Lake serves a dataset video as a file asset. Frontend players receive the stored video at
its encoded bitrate. This is separate from the adaptive streaming available through Media Library.
[Sanity dataset asset types](https://www.sanity.io/docs/content-lake/assets#video-assets)

Automatic preparation applies to new and replacement images and videos in the plugin's Payload
admin upload. Audio, documents and other files keep the bytes supplied by the caller. REST and Local API calls
upload the file supplied by the caller. Browser processing is a publishing convenience. Server-side
validation, authorization and upload limits apply independently.

## Choose where to optimize

Use [configuration](./configuration.md) to set publishing limits, the [media management guide](./media-admin.md)
for crop and poster workflows, and [frontend integration](./consumers.md) for responsive delivery.
