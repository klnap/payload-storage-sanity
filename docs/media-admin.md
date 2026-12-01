# Media admin UI

The plugin adds a media gallery and detail view to Payload's Admin. Uploads, navigation, and
permissions stay Payload's own.

## Gallery

![Media gallery with justified image tiles](./assets/media-gallery.png)

The gallery replaces Payload's media list for collections that use it. A collection with its own list
view keeps that view.

- **Justified:** rows keep each image's aspect ratio, up to 2.5:1. Wider panoramas use a 2.5:1 tile and
  show the image letterboxed inside it.
- **Grid:** equal tiles with `object-fit: cover`.
- **List:** Payload's native table.
- **Media type:** a persistent icon labels images, video, audio, and files without relying on hover.
- **Video tiles:** the confirmed poster is the default thumbnail. On hover-capable devices, a muted
  native preview may play briefly after a delay. Only the active tile starts a preview; leaving the tile,
  changing views, or unmounting stops it. Reduced-motion preferences disable hover playback.
- **Other files:** file-type artwork with the filename visible.
- **Selection and bulk actions:** Payload's row selection stays available. Selection drawers support it
  when Payload provides the callbacks.

![Two items selected, with the selection bar showing Edit and Delete](./assets/media-selection.png)

- **Native controls:** Payload's search, filter, and column controls stay around the gallery.

The gallery does not add an uploader. Uploads use Payload's native upload input. It is enabled by
default where it applies:

- `admin.gallery: false` keeps the native list for all collections.
- `collections.<slug>.admin.gallery` overrides it for one collection.

The gallery appears in supported selection drawers, not in upload or create drawers.

## Detail view

![Media detail view with the title and a large preview](./assets/media-detail.png)

Opening a media document shows:

- A bounded, aspect-preserving preview with padding around it. Images show a blur placeholder when one
  is available. Video uses native browser controls and displays the active poster when present. Set
  `admin.videoPlayer: 'next-video'` to use `next-video/player` with the YouTube theme from `player.style`;
  install both optional packages in the Payload application to enable it.
- Available dimensions and video duration. The preview reads duration from the video when it loads.
- The media URL and a compact row of file details below the preview.
- Audio uses native browser controls. Supported documents preview in the same frame as images and video. File details and downloads are also available for other formats.
- An **Asset** tab for editable title, alt text, and configured localized fields.
- A **References** tab that lists where the asset is used. See [References](./references.md).

The video editor drawer keeps the player, crop and focal-point controls, and poster timeline together.
**Apply Changes** stages the selected crop, focal point, and poster locally. **Save** persists them with
the document. Poster-only and focal-point-only changes leave the video bytes unchanged. The poster and
video use the same root-level `focalX` and `focalY` values.

The plugin adds no separate Metadata tab. Sanity asset data stays in the hidden, read-only `sanity.asset`
field.

The plugin adds its title input when the collection has no `title` field. Set
`admin.titleInput: false` globally or under `collections.<slug>.admin` to omit that generated field
for any file type.

`AssetPreviewFrame` is exported from `@klnap/payload-storage-sanity/admin` for custom admin
previews. Compose media content as children and place optional controls in `startAction` and
`endAction`; the shared frame keeps preview sizing and spacing consistent.

### Document previews

Saved documents preview directly from the configured Sanity CDN. PDF uses the browser's built-in viewer in the existing preview frame. The plugin
checks that the CDN serves a PDF before embedding it. Inline display requires
native PDF support, a cross-origin CDN that permits the verification request,
and browser and server policies that allow framing. A browser can block the
iframe without reporting a reliable error. The toolbar provides an open-in-new-tab
link for cross-origin documents and a download link using the Sanity CDN's
`dl` parameter.

TXT, XML and Markdown are shown as source text. JSON is indented when it is
small and valid. CSV is shown as a table with up to 60 rows, 12 columns and
512 characters per cell. Large or incomplete previews show only a portion of
the source, with a download link for the complete file. Text previews read up
to 128 KiB from the CDN, require CORS for cross-origin requests, and scroll
inside the frame. Other formats retain their file details and download action.
Gallery cards and upload fields keep their lightweight file icons.

## Previews in upload fields

Upload fields that point to a Sanity media collection use Payload's native asset cards and
selection controls. Image and video previews use the original aspect ratio. Videos show their
poster when available and play inline, muted and looping, on hover. Audio and file cards keep
their compact thumbnail. Existing custom Field components and `displayPreview: false` take precedence.

Set a plugin-wide default with `sanityStorage({ /* credentials */, admin: { previewSize: 'medium' } })`.
An upload field can override it, including in Globals, arrays, blocks, and `hasMany` fields:

```ts
{
  name: 'heroAsset',
  type: 'upload',
  relationTo: 'media',
  custom: { sanityStorage: { previewSize: { width: 480, height: 270 } } },
}
```

Use `'small'` (150 × 100 px), `'medium'` (240 × 160 px), `'large'` (360 × 240 px), or an object
with positive integer `width` and `height` in pixels. The field override wins over the plugin
default, then the built-in `'small'` preset. Invalid values raise a configuration error. The
preview box scales down when space is limited. Image and poster thumbnails use Sanity CDN
transformations for display, without creating stored variants.

## Upload feedback

While a save sends bytes to storage, the main content area becomes `inert` and `aria-busy`, so editors
cannot change fields during the upload. The save toast says “Uploading…” while bytes are in flight
and then shows the result. Standalone uploads and saves that redirect also show upload progress.
Set `admin.uploadBusyShield: false` to turn off the busy shield for a collection.

## Crop

The plugin does not use Sanity's non-destructive crop metadata. It applies Payload's crop to the image
bytes, uploads the cropped result as a new Sanity asset, and points the existing media document at it.

This is deliberate: the new cropped version becomes the active image of that media document. CDN
transformations cannot restore pixels removed by the crop. The previous asset and previously exposed
URLs can remain available, so this is not guaranteed secure redaction.

For a saved Sanity image, **Apply Changes** previews the crop from the image already displayed.
**Save** retrieves the original and applies the crop through Payload Sharp or the PostgreSQL Sanity
crop path described below. With Sharp and the built-in upload transport, a newly selected file uses
its local preview until **Save**, when Payload crops the uploaded bytes. Other configurations keep
browser Canvas processing for newly selected files.
The local path supports JPEG, PNG, and WebP up to 50 MiB and 50 megapixels, subject to browser
memory and encoder support. An unsupported crop leaves the original unchanged.

The video editor can also physically crop a video in browsers with the required WebCodecs encoders. It
uses Mediabunny in a lazily-created browser worker, supports local files and CORS-enabled Sanity URLs,
and currently limits source frames to approximately 4K resolution, local source files to 1 GiB,
duration to 30 minutes, and prepared output to 100 MB (or a lower configured upload limit). The output
is Fast Start MP4/H.264 with compatible audio preserved or encoded as AAC. Unsupported codecs, cross-origin
restrictions, or failed validation leave the current video and poster unchanged. Browser and host
limits may be lower. With optimization disabled, ordinary uploads keep the selected file. Poster selection and focal-point edits reuse the video.

Sharp-specific Payload upload options such as `resizeOptions`, `formatOptions`, `trimOptions`,
`constructorOptions`, or `withMetadata` still require the host application's `sharp` configuration;
the plugin fails early if these options are configured without it. Existing host collections can
keep their Sharp configuration.

Without Sharp, the API can crop an existing Sanity JPEG, PNG, or WebP on a transaction-capable
PostgreSQL adapter. Send an update by media ID with the Payload `uploadEdits.crop` query object.
Set `uploadEdits.sourceAssetId` to the asset's current Sanity ID. A stale ID returns HTTP 409.
Use `unit: '%'` for percentages or `unit: 'px'` for source pixels, alongside `x`, `y`, `width`,
and `height`. The plugin derives a Sanity CDN `rect` request from the current asset, downloads at
most 16 MiB (or the collection's lower image upload limit), and uploads the resulting bytes through
the existing storage adapter. The crop area is limited to 25 megapixels. Resize-only requests, bulk
crops, and combining a crop with a new file upload require a different workflow: use the browser
editor or configure host Sharp for supported native Payload transformations.

Cropping does not delete the uncropped asset or revoke its URL. Video crop also prepares a poster from
the same selected frame and crop rectangle, remaps the shared focal point into the new coordinates,
and stages both outputs for the normal Payload save flow. See [asset lifecycle](./asset-lifecycle.md).

### Video optimization

In `full` storage mode, new and replacement video files uploaded through the plugin's Payload admin
use the `1440p` policy by default. Compliant files keep their original bytes. Editors can still apply
physical crops, select posters, and set focal points on existing videos.

| Configuration | Video policy |
| --- | --- |
| Omitted `optimization` or `optimization: {}` | `1440p` |
| `optimization: false` | All automatic media preparation disabled |
| `optimization: { video: false }` | Automatic video preparation disabled |
| `optimization: { video: { preset: '1080p' } }` | `1080p` |

If your publishing workflow requires original video bytes, including files the editor's browser cannot
prepare, set `optimization: { video: false }` at the plugin level. Explicit crops still run in the
browser when requested. Existing upload limits apply.

| Preset | Long edge | Short edge | FPS limit | Video at 30 FPS | Video at 60 FPS |
| --- | ---: | ---: | ---: | ---: | ---: |
| `720p` | 1280 px | 720 px | 60 | 2.5 Mbps | 4 Mbps |
| `1080p` | 1920 px | 1080 px | 60 | 4 Mbps | 6 Mbps |
| `1440p` | 2560 px | 1440 px | 60 | 6 Mbps | 10 Mbps |

Use 720p when transfer size is the main constraint, 1080p for general web playback, and 1440p
when fine detail matters. The 1440p preset can preserve the smoothness of a 60 FPS recording while
reducing the pixel count of 4K. The bounds apply to either orientation and also fit square and
ultrawide video. Downscaling follows the source proportions, subject to rounding down to even pixels.

A preset can override either dimension, the frame rate limit, the video bitrate or audio retention.

```ts
optimization: {
  video: {
    preset: '1440p',
    overrides: { maxFrameRate: 30, removeAudio: true },
  },
},
```

Use `custom` to specify all five settings, including resolutions above the built-in presets.
`preset` and `custom` are mutually exclusive. Bitrates are in bits per second.

```ts
optimization: {
  video: {
    custom: {
      maxLongEdge: 3840,
      maxShortEdge: 2160,
      maxFrameRate: 60,
      bitrate: 16_000_000,
      removeAudio: false,
    },
  },
},
```

The previous `admin.videoOptimization` editor setting has been replaced by `optimization.video`.
Apply any project policy at the top level and remove the old admin setting.

Video is prepared as H.264 in MP4 with variable bitrate. Compatible AAC tracks are copied.
Audio that needs conversion uses AAC with a 192 kbps target per track. Audio removal requires
`removeAudio: true`. Preset bitrate targets scale with the output pixel count and frame rate.
An explicit bitrate in `overrides` or `custom` sets the target for the selected policy. The measured input bitrate also caps this target. Reducing the frame size or FPS of compatible video lowers that cap. Frames below the
limit retain their timing, including fractional and variable frame rates. Above the limit, excess
frames are dropped, so the resulting rate can be lower than the cap. Higher FPS can require more bits
to preserve detail. File size depends on the clip duration, complexity, encoder, audio and container
overhead. The target bitrate is a planning input and cannot guarantee visual quality or compression.
If a compatible video grows during automatic re-encoding, Save reports an error. Crop and codec
conversion may require a larger output.

A compliant MP4 is kept as-is. The worker copies encoded tracks when a change only requires a new
container or MP4 layout. Fast Start puts the metadata needed to initialize playback ahead of the media
bytes, helping progressive playback begin earlier. Physical crop and optimization both produce that
layout. Applying a crop combines it with the configured policy in one pass.

**Apply Changes** stages crop and poster edits in the browser. **Save** prepares a newly selected file
when needed and submits the actual result through the existing internal, Cloudflare Worker or custom
transport. Changing the poster, focal point or document metadata alone keeps the video bytes.
A failed upload can reuse a prepared result while its source is still selected. Cancelling during
processing stops the local operation. Saving again retries it.

The worker uses the editor's WebCodecs implementation, so Payload and upload transports do not need
encoder resources. SDR H.264 and HEVC processing depends on the exact browser, device and codec
profile. HDR, Dolby Vision, wide-gamut inputs and HEVC bit depths the browser pipeline cannot safely
transform require a compatible SDR export. Files can also be rejected if extra tracks cannot be
preserved, or if the browser lacks a decoder or encoder for a retained track. Codec support and
hardware availability vary by device. A compliant original can be preserved without a decoder.

The browser reads sources up to 1 GiB and prepares outputs up to 100 MB, subject to lower collection
and transport limits and device constraints. Source frames up to approximately 4K and recordings up
to 30 minutes are supported by this browser path. Sanity's five-minute dataset asset upload limit
measures transfer time. Hosting and proxy limits also apply.

Content Lake serves an uploaded video as a file asset. Sanity's Image CDN transforms images on
request. Playing a file through a frontend player changes how it is displayed, while the bytes and
bitrate come from the stored video. Prepare the file ahead of upload to reduce its storage and
delivery cost. [Sanity asset types](https://www.sanity.io/docs/content-lake/assets) ·
[Sanity technical limits](https://www.sanity.io/docs/content-lake/technical-limits)

Automatic preparation applies to new and replacement videos in the plugin's Payload admin upload.
Existing videos stay in place until an editor applies a physical crop or selects a replacement.
REST and Local API calls upload
the file supplied by the caller. Browser processing is a publishing convenience. Server-side
validation, authorization and upload limits apply independently.

## Focal point

Focal point is non-destructive. Editors set it in Payload's focal-point control. It is stored in `focalX`
and `focalY`, and changing it does not upload the image again.

`SanityImage` applies the coordinates as CSS `object-position` with `object-fit: cover`.
`buildSanityImageUrl()` does not read them. Use focal point to frame an image; use crop to remove pixels.
Video and its poster share the same Payload root-level coordinates, and `SanityVideo` applies them in
cover mode to both.

## Video poster frame

Open **Choose video poster frame** on a new or saved video, pick a frame, and click **Apply Changes**.
The confirmed frame is previewed locally. **Save** commits the document and its poster together.
Poster-only changes to an existing video leave the video bytes intact. If the poster upload fails,
the form retains the selection for retry. Canceling does not create a Sanity asset.

For a video crop, **Apply Changes** updates the local preview and keeps the source available in the
editor. Reopen it and use **Crop → Reset**, then **Apply Changes** to restore the full source frame
before saving. **Save** processes the crop in the browser and uploads the cropped MP4 and its poster
through the configured transport. An MP4 keeps its filename. Other input formats keep the basename
and use the `.mp4` extension.

The editor reads local files directly. For saved videos, the admin player and editor use an
authenticated Payload route that streams byte ranges from the configured CDN. The route checks
read access and the source asset identity. Public video URLs continue to point to the configured CDN.

New posters use the video's original filename as their stem, for example
`interview-01_poster.jpg`. Sanity can reuse an existing asset for identical image bytes, in which
case it keeps that asset's filename.

Replaced technical posters remain in Sanity. The package cannot prove exclusive ownership against
content-addressed deduplication and references outside Payload, so it does not automatically delete old
poster assets. It never deletes ordinary images as poster cleanup.

Crop and focal-point controls are on by default. Turn either off per collection through Payload's upload
options:

```ts
{
  slug: 'media',
  upload: {
    crop: false,
    focalPoint: false,
  },
}
```

## Editorial metadata

Unless the collection already defines them, the plugin adds:

- An editable **title** field.
- An **alt** field. Without Payload localization it is one field; with localization it is a locale group.

```ts
collections: {
  media: {
    alt: { required: true },
  },
}
```

`alt.required` requires non-empty alt text in each locale. `alt.enabled: false` skips the plugin's alt
field. An existing `alt` field in the collection takes precedence.

Populated responses include alt text for the request locale. Use it for `<img alt>`. `alt=""` marks an
image as decorative.
