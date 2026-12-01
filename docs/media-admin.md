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
duration to 30 minutes, and output to 128 MiB. The output
is MP4/H.264 with compatible audio preserved or encoded as AAC. Unsupported codecs, cross-origin
restrictions, or failed validation leave the current video and poster unchanged. Browser and host
limits may be lower. Ordinary uploads, poster selection, and focal-point edits do not load the video
processor.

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

Open **Optimization** in the video editor. **Original** is selected by default,
and **Web** is marked Recommended.

| Preset | Maximum frame bounds | Target video bitrate | Maximum FPS |
| --- | --- | --- | --- |
| Original | Source | Source | Source |
| High | 2560 × 1440 | 8 Mbps | 30 |
| Web | 1920 × 1080 | 4 Mbps | 30 |
| Compact | 1280 × 720 | 2 Mbps | 30 |

The bounds swap for portrait video. Encoded dimensions preserve aspect ratio and
round down to even pixels without upscaling. The estimate uses the target
bitrate, clip duration and an allowance for retained audio and container
overhead. The measured result can differ, particularly when compatible tracks
are copied. The editor checks the actual output against the browser processing
limit (128 MiB) and any lower collection or upload transport limit.

Optimized output is H.264 in a regular Fast Start MP4. AAC audio is copied when
compatible. Other supported audio is encoded as AAC, using the existing
lazy-loaded fallback if native AAC encoding is unavailable. **Remove audio**
omits audio from the resulting file. Compatible video is copied when only the
container, Fast Start layout or audio needs changing. Matching Fast Start MP4s
are kept as-is when the editor can confirm that layout. Original leaves the
video intact unless you apply a physical crop.

**Apply Changes** runs the crop and optimization together in the browser,
with progress and cancellation, and stages the result and matching poster
locally. **Save** submits the staged result through the existing upload
transport. Changing only the poster or focal point of a staged edit reuses its
processed video. If processing fails, try a smaller preset, remove audio if the
error is audio-specific, or select Original and clear the crop to retain the
source. Codec support depends on the file, browser and device.

Set `admin.videoOptimization` on the plugin or a collection. Omit it for
the built-in presets and the Original default. Use `false` to hide the
optimization section. A `presets` map replaces the built-in editable list,
so you can override entries, add presets, or omit entries. Original is always
available. `defaultPreset` accepts `'original'` or any configured ID.

```ts
admin: {
  videoOptimization: {
    defaultPreset: 'web',
    presets: {
      web: { label: 'Web', maxResolution: 1080, videoBitrate: 4_000_000, maxFps: 30 },
      uhd: { label: '4K', maxResolution: 2160, videoBitrate: 16_000_000, maxFps: 30 },
    },
  },
},
```

`maxResolution` is the maximum short edge. The corresponding long edge is
bounded to 16:9. The root package exports `VideoOptimizationOptions` and
`VideoOptimizationPreset`.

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
