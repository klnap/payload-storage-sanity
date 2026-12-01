# Media management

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

Uploads use Payload's native upload input. Where the collection and user permissions allow it, use
Payload's bulk upload action to select multiple files (`upload.bulkUpload` controls the action).
Use the gallery's media-type menu to filter **Images**, **Videos**, **Audio**, or **Files**, or return to **All**. The gallery keeps
Payload's native search and filters available.

The gallery is enabled by default where it applies:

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

The video editor drawer keeps the player alongside **Crop**, **Focal Point**, and **Poster Frame**.
Automatic optimization follows the [developer configuration](./asset-optimization.md).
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
their compact thumbnail. Single images and videos use a full-width frame with corner actions and no
CDN link or metadata. Existing custom Field components and `displayPreview: false` take precedence.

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

Use `'small'` (150 × 150 px), `'medium'` (320 × 320 px), or `'large'` for the taller, full-width
cover frame. Custom sizes take positive integer `width` and `height` in pixels. The field override
wins over the plugin default, then the built-in `'small'` preset. Invalid values raise a configuration error. The preview box scales down
when space is limited. Image and poster thumbnails use Sanity CDN transformations for display,
without creating stored variants.

`hasMany` previews use the Justified layout from the Media gallery. Photos and video posters
fill the tiles edge to edge. Videos play muted and loop while hovered. Hover or focus a tile
to reveal **Edit** on the left and **Remove** on the right. When sorting is enabled, grab the tile
itself to move it.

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
**Save** retrieves the current uncropped asset and applies the crop through Payload Sharp or the PostgreSQL Sanity
crop path described below. With Sharp and the built-in upload transport, a newly selected file uses
its local preview until **Save**, when Payload crops the uploaded bytes. Other configurations keep
browser Canvas processing for newly selected files.
The local path supports JPEG, PNG, and WebP up to 50 MiB and 50 megapixels, subject to browser
memory and encoder support. An unsupported crop leaves the current asset unchanged.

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

Cropping prepares a new asset. After Save commits, the prior asset is eligible for automatic deletion
when it is unreferenced and within the configured dedicated dataset; otherwise it is retained. A CDN
cache may continue serving its URL temporarily. Video crop also prepares a poster from
the same selected frame and crop rectangle, remaps the shared focal point into the new coordinates,
and stages both outputs for the normal Payload save flow. See [asset lifecycle](./asset-lifecycle.md).

### Image optimization

See [image preparation, formats, and limits](./asset-optimization.md#images).

### Video optimization

See [video preparation, bitrate, and codec support](./asset-optimization.md#video).

## Focal point

Focal point is non-destructive. Editors set it in Payload's focal-point control. It is stored in `focalX`
and `focalY`, and changing it does not upload the image again.

`SanityImage` applies the coordinates as CSS `object-position` with `object-fit: cover`.
`buildSanityImageUrl()` does not read them. Use focal point to frame an image; use crop to remove pixels.
Video and its poster share the same Payload root-level coordinates, and `SanityVideo` applies them in
cover mode to both.

## Video poster frame

When a video file is uploaded through the enhanced editor, **Save** creates a poster from the first
frame unless a frame was selected explicitly. When the video bytes stay intact, a failed first-frame
capture shows a warning and the video can still be saved. A prepared replacement that needs a new
poster stops the save if the browser cannot capture the matching frame.

Open **Choose video poster frame** on a new or saved video, pick a frame, and click **Apply Changes**.
The confirmed frame is previewed locally. **Save** commits the document and its poster together.
Poster-only changes to an existing video leave the video bytes intact. If the poster upload fails,
the form retains the selection for retry. Canceling does not create a Sanity asset.

For a video crop, **Apply Changes** updates the local preview and keeps the source available in the
editor. Reopen it and use **Crop → Reset**, then **Apply Changes** to restore the full source frame
before saving. **Save** processes the crop in the browser and uploads the cropped MP4 and its poster
in the same save. The cropped video uses the configured transport. The Admin sends the bounded
poster draft with the document to Payload, which validates its video binding and uploads it to
Sanity. Saving a poster requires a PostgreSQL request transaction with advisory lock support.
An MP4 keeps its filename. Other input formats keep the basename and use the `.mp4` extension.

The editor reads local files directly. For saved videos, the admin player and editor use an
authenticated Payload route that streams byte ranges from the configured CDN. The route checks
read access and the source asset identity. Public video URLs continue to point to the configured CDN.

New posters use the source video's filename as their stem, for example
`interview-01_poster.jpg`. Sanity can reuse an existing asset for identical image bytes, in which
case it keeps that asset's filename.

Replaced technical posters follow the same post-commit cleanup checks as other Sanity assets. The
plugin retains them while Payload history or a Sanity reference uses them. Configure a dedicated
dataset; in a shared dataset set `deleteSanityAssets: false`. Cleanup failures remain recoverable
through the admin-only [asset cleanup reconciliation route](./asset-lifecycle.md#automatic-sanity-asset-cleanup).

Crop and focal-point controls are on by default. Turn either off per collection through Payload's upload
options:

```ts
{
  slug: 'media',
  fields: [],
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

## Admin translations

The plugin ships English defaults under `payload-storage-sanity`. Override the keys you need
in your Payload config. Supported admin languages inherit the English text for omitted keys.

```ts
i18n: {
  translations: {
    en: {
      'payload-storage-sanity': {
        uploadRevertReplacement: 'Undo file replacement',
        uploadEditImage: 'Edit image',
        uploadEditVideoPoster: 'Select a video poster',
        videoProcessingProgress: 'Cropping video… {{percent}}%',
      },
    },
  },
},
```

Use the same keys under another supported admin language to translate the plugin. Preserve
placeholders such as `{{percent}}`. Text supplied by Payload itself uses Payload's translation
namespaces.

## Storage Usage

Open **Sanity Usage** from the collection toolbar to inspect Sanity project-wide usage, including
storage and bandwidth where Sanity reports them. The drawer uses the server-side Sanity token and
Payload's access checks. See [Sanity Usage](./sanity-usage.md) for permissions, quota settings, and
metric availability.

<!--
Screenshot placement for maintainers:
- Gallery and Detail view already have images directly under their headings.
- Add the image editor at the end of the image workflow under Crop.
- Add the video editor with its selected frame under Video poster frame.
- Add a mixed-media example under Previews in upload fields.
- Add the project usage drawer under Storage Usage.
Place supplied files in docs/assets and add Markdown image references once the files exist.
-->
