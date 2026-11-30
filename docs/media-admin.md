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
- Available dimensions and video duration. Missing Sanity metadata stays unavailable.
- Audio uses native browser controls. Other files keep Payload's file card with icon, filename, URL,
  size, and MIME type.
- An **Asset** tab with the editable title and alt text, Payload's upload and replacement controls, and
  the Sanity asset details.
- A **References** tab that lists where the asset is used. See [References](./references.md).

Video does not show image crop controls. Poster selection, save confirmation, and its shared focal point
are kept together in the poster editor drawer. The poster and video use the same root-level `focalX` and
`focalY` values. Editing only the focal point updates Payload metadata; it does not upload new bytes.

The plugin adds no separate Metadata tab. Sanity asset data stays in the hidden, read-only `sanity.asset`
field.

## Upload feedback

While a save sends bytes to storage, the main content area becomes `inert` and `aria-busy`, so editors
cannot change fields during the upload. An upload toast shows progress. Payload's save and error
handling stay in place. Set `admin.uploadBusyShield: false` to turn this off for a collection.

## Crop

The plugin does not use Sanity's non-destructive crop metadata. It applies Payload's crop to the image
bytes, uploads the cropped result as a new Sanity asset, and points the existing media document at it.

This is deliberate: the new cropped version becomes the active image of that media document. CDN
transformations cannot restore pixels removed by the crop. The previous asset and previously exposed
URLs can remain available, so this is not guaranteed secure redaction.

Image cropping in the enhanced media editor runs in the browser with image decoding and Canvas APIs;
the plugin does not require Payload Sharp or native image binaries for that workflow. It supports
JPEG, PNG, and WebP input up to 50 MiB and 50 megapixels. Browser encoder availability and memory still
apply. Canceling prevents the prepared crop from replacing the current form file. A browser decode or
Canvas encode already in progress may finish before its resources are released. Animated images, SVG,
and other formats remain uploadable but cannot be physically cropped by this editor. An unsupported
crop fails without replacing the original.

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

## Focal point

Focal point is non-destructive. Editors set it in Payload's focal-point control. It is stored in `focalX`
and `focalY`, and changing it does not upload the image again.

`SanityImage` applies the coordinates as CSS `object-position` with `object-fit: cover`.
`buildSanityImageUrl()` does not read them. Use focal point to frame an image; use crop to remove pixels.
Video and its poster share the same Payload root-level coordinates, and `SanityVideo` applies them in
cover mode to both.

## Video poster frame

Open **Choose video poster frame** on a saved video, move the timeline, and wait for the decoded frame
and timestamp to update. Seeking only previews the frame locally; it does not upload. **Save poster**
uploads only the confirmed JPEG through the configured upload transport and updates the existing video's
poster metadata. Canceling does not create a Sanity asset. If a new video has not been saved yet, save
the video first, then open its poster editor.

The editor reads frames from the local selected video or the Sanity video URL. Unsupported codecs,
cross-origin canvas restrictions, and decoding failures are shown in the editor with a retry path. The
source video must still match when the poster is finalized. Saving a poster does not submit unrelated,
unsaved editorial fields or re-upload the video.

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

## Optional player dependency

The default native preview does not install `next-video`. If you opt into the themed preview,
`next-video@2.8.3` also installs its separate Vercel Blob tooling. That tooling brings in
`@vercel/oidc@3.8.10`, `@vercel/cli-config@0.3.1`, and `zod@4.1.11`, which is affected by
[GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). The plugin's themed
preview imports `next-video/player`, whose browser bundle excludes this chain. The advisory
still applies to the transitive dependency when installed. OIDC 5.0.0 uses CLI config 0.4.0 with
Zod 4.6.6 or later. Blob 2.9.0 still selects OIDC 3.x, which pins the affected CLI config. The native
preview avoids that dependency chain entirely.
