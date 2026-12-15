# Changelog

## 0.7.1

### Patch Changes

- 220b9c9: Keep the nine README screenshots available from an immutable source revision while excluding them from the package. Update media discovery terms.

## 0.7.0

### Minor Changes

- c183ef2: Use next-video for all interactive video playback. The package now installs next-video and player.style automatically. Background playback continues to use next-video/background-player.

  Breaking change for Admin integrations. Remove `admin.videoPlayer` at plugin and collection level. Replace imports from `@klnap/payload-storage-sanity/admin/video` and `AssetUploadNextVideo` with `AssetUpload` from `@klnap/payload-storage-sanity/admin`. The `VideoPlayer` prop is removed. Regenerate the Payload import map after upgrading.

  The package now installs `@sanity/client` automatically. The image URL helper accepts clients with a compatible `config()` method. Payload supplies translations. Keep the `@payloadcms/plugin-cloud-storage` peer at exactly the same version as Payload and its UI. For a pinned older Payload host, use the npm root override `"@payloadcms/plugin-cloud-storage": "$payload"` to match the host version.

## 0.6.0

### Minor Changes

- d61da1d: Export the `LocalizedMediaFields` Admin component and use it for the plugin's locale groups, so they render in the initial document HTML.
- a0e6215: Add opt-in server processing for images and video in the existing Payload application. Sharp prepares images and an administrator-provisioned FFmpeg and ffprobe prepare video. Choose browser or server per media type through `processing`; browser processing remains the default.

  Import `sanityStorage` from `@klnap/payload-storage-sanity/server` to use server processing. It finalizes validated media through the existing upload and asset lifecycle, and the portable root entrypoint keeps working without Sharp or FFmpeg. The package now exports the `ProcessingMode` and `ProcessingOptions` types.

  Server processing keeps its state in the upload session collection. The collection gains a `processing` kind and indexed `assetId`, `processingSourceAssetId` and `processingPosterAssetId` fields. Existing PostgreSQL installations using an external upload transport must generate, review and apply the Payload database migration before deploying, even if they continue using browser processing. Asset cleanup now keeps assets that an active processing session still references.

- d41bf5a: Fill the empty space around contained Admin media previews with a persistent blurred copy of the same media. The sharp foreground stays fully visible and uncropped, and the background remains after loading. One shared layer serves the galleries, relationship previews, media selection, detail preview and the poster frame preview; the interactive crop canvas stays neutral. Images use their Sanity LQIP or an already loaded or 64px thumbnail, videos use their existing poster, and transparent images keep their current presentation.

### Patch Changes

- a0e6215: Treat unsupported automatic image transformations as a safe original-file fallback while preserving explicit crop failures and upload limits.

  Resize supported JPEG, PNG and WebP files with ICC or descriptive metadata while preserving displayed geometry and transparency. Drop obsolete metadata reconstruction and use the prepared file for either upload transport. Admin crops run through the selected engine. The default image long edge is 3840 pixels. JPEG and WebP resize use Canvas quality 0.92 or the Sharp encoder default. An explicit `optimization.image.quality` override still applies. Native JPEG preparation checks up to 60 million input pixels while keeping existing byte and concurrency limits.

  Keep compatible videos at their original bitrate when they fit the geometry and frame rate policy. Use adaptive bitrate for required encoding and preserve an explicit bitrate override.

  Use stored original bytes when validating external image uploads and when preparing staged images in server mode. Keep Admin upload previews available during server rendering.

  Record replaced external processing sources in the existing post-commit cleanup outbox when the final asset is saved. The existing claim grace period and reference checks still apply.

  Apply configured video resizing, frame rate and bitrate requirements when removing audio in either engine. Keep video stream copying for compatible audio-only edits.

  Keep media preparation attached while Payload refreshes its form serializer during a save.

- d61da1d: Consolidate the product documentation into the README, add a performance record, and ship only the README, CHANGELOG, PERFORMANCE and SECURITY documents with the README screenshots. Correct the Sanity folder description.
- d41bf5a: Find FFmpeg and ffprobe for server video processing without configuration: `/usr/bin` first, then the `PATH` directories that only the administrator can change. `PAYLOAD_SANITY_FFMPEG_DIR` remains the override, and an invalid value now stops startup instead of being ignored. Startup errors name the processing mode, the missing executable or unmet capability, and how to correct it. Browser processing, server image processing and the upload transports never require FFmpeg.
- d61da1d: Browser and server media preparation follow one editing lifecycle. Apply Changes records pending crop, focal point and poster edits and updates the unsaved preview. Save runs the required preparation through a shared execution contract, reports Processing (with a percentage when reliable progress is available) and Uploading for the upload stage, and uses Payload's native submission result. Avoid redundant transformations and preserve valid prepared results for retries.

  Keep an accepted original when optional preparation is unavailable, never bypass an explicit crop or audio removal, and protect meaningful tracks.

  Keep required preparation attached while Payload refreshes its native form serializer. Load the complete image and video editors on demand with one drawer-wide loading indicator, and keep the themed player and video frame sampling off unrelated Admin views.

  Keep Usage Drawer errors hidden until its deferred content is ready so the initial loading indicator remains the only visible content.

- a0e6215: Unify Media Detail and upload relationship previews around shared preview primitives and media rendering while preserving compact relationships and native Payload actions.

  Use one neutral frame, action bar, and footer for media details. Keep transparency checkerboards within images and share the preview surface with relationship, gallery, and selection thumbnails.

- d41bf5a: Generate Cloudflare Worker projects with Wrangler 4.171.0, whose Miniflare resolves a patched `ws`.
- 81f2a41: Verify at startup that the configured FFmpeg supports the `reset_sar` option of the scale filter that server video processing uses, instead of failing on the first video operation. Server video processing requires FFmpeg and ffprobe with the required codecs, protocols, and filters. FFmpeg 8.0 or newer is recommended. The scale filter must support reset_sar. FFmpeg 8.1 has been verified in integration tests.
- d41bf5a: Honor `sync.webhook.maxBodySizeBytes` on the registered webhook endpoint. The default remains 256 KiB.

## 0.5.0

### Minor Changes

- a2c7001: Preview PDFs and bounded text documents in the native media detail frame, with direct CDN downloads and no document content requests from thumbnails.
- a2c7001: Add an opt-in YouTube-themed next-video player for video detail previews and keep poster editing and shared focal controls together in the editor drawer.
- a2c7001: Prepare new and replacement images and videos in the Payload admin by default in full storage mode. Supported photos fit a 4096 px long edge when resizing is needed. Video uses 1920 × 1080 bounds in either orientation, up to 60 FPS and adaptive bitrate.

  Override individual values directly under `optimization.image` and `optimization.video`. Set either to `false` to keep originals of that type, or set `optimization: false` to disable both. Keep compliant files, combine crop and preparation in one encode, and send the resulting bytes through the configured transport.

- a2c7001: Use `Asset` for normalized populated relationships, with MIME-specific `ImageAsset`, `VideoAsset`, `AudioAsset`, and `FileAsset` types. Replace the former `consumer` preset with `default`. The normalized contract uses Payload's native fields, persists known video dimensions, classifies assets from stored MIME types, and exposes poster presentation data without provider snapshots or frame timestamps.

  Upgrade existing PostgreSQL databases with the [native asset fields migration](https://github.com/klnap/payload-storage-sanity/blob/v0.5.0/docs/migrations/postgres-upgrade.md) before applying the new Payload schema. It backfills native dimensions and migrates posters across live documents and versions.

- a2c7001: Allow media collections to declare additional localized text fields using Payload content locales.
- a2c7001: Breaking: mount all plugin-owned REST endpoints under `/sanity-storage` within Payload's configured `routes.api`. Update direct callers and Sanity webhook URLs, and remove `sync.basePath`, `sync.webhook.path`, and `sync.reconcile.path`. The built-in Cloudflare Worker accepts uploads at `/sanity-storage/upload`. Upgrade the Worker and Payload plugin together and request fresh tickets for in-flight uploads. Custom transport URLs and native Payload collection endpoints are unchanged.
- a2c7001: Use plain CSS and native Payload controls in the admin. The plugin registers the stylesheet automatically. For custom integrations with an explicit CSS import, use `@klnap/payload-storage-sanity/styles/admin.css`.

  Update custom admin imports to `AssetUpload`, `AssetUploadNextVideo`, and `AssetPreviewFrame` where applicable. Use the References and metadata views provided by the plugin. Regenerate the Payload import map after upgrading.

- a2c7001: Add a native Payload drawer for Sanity asset storage and bandwidth usage. Native Payload permissions protect the action and endpoint by default, with an optional access override. The feature uses the existing server-side Sanity token and supports published base plan presets and project-specific quota overrides.
- a2c7001: Add Sharp-independent browser image cropping and opt-in physical video cropping with Mediabunny and WebCodecs. Support physical API cropping of existing Sanity images on PostgreSQL hosts without Sharp through the Sanity CDN and the usual Payload upload lifecycle. Reject unsupported API byte transformations without Sharp, and fail early for Sharp-only collection upload options in that configuration.
- a2c7001: Configure upload relationship previews with `admin.previewSize` and per-field `custom.sanityStorage.previewSize`. Single image and video previews use responsive native upload cards. Use `small`, `medium`, `large` for a taller cover frame, or custom dimensions. Multi-asset fields share the gallery's justified layout with native edit, remove and sort controls.

### Patch Changes

- a2c7001: Validate poster drafts against the full video checksum, including large browser uploads. Retry an internal save with the matching Sanity asset when available and reuse a valid external upload receipt for the same selected video.
- a2c7001: Initialize Cloudflare upload projects with `payload-storage-sanity init cloudflare-worker`. Simplify upload setup with application-scoped Worker names, consistent secret names, and a collision-safe first deployment using existing Wrangler authentication.

  The initializer now creates an ignored, private local secrets file with a generated signing secret. First deployment uses a separate `.env.deploy` file by default, with environment-specific files for staging and production. Payload and the Worker can use separate Sanity tokens.

  Use `--no-local-secrets` when local credentials come from dotenv or an external provider. Re-running init preserves the existing secret setup.

  First deployment supports credentials injected by a CI runner or secret manager through `--secrets-from-env`. Ordinary Worker updates can inherit existing Cloudflare secrets.

- a2c7001: Default the Payload admin fallback language to English when the host does not configure one. Media editor and upload diagnostics use the plugin translation namespace, with English text for missing keys.
- a2c7001: Allow Sanity asset deduplication to query protected snapshot fields internally while disclosing only media documents the requester can read. Reject assets with an incompatible MIME type in image consumers.
- a2c7001: Allow slow external uploads with a durable claim to finish within a bounded grace period. Ticket admission and replay protection remain unchanged. Preserve localized draft status when finalization updates a media document.

## 0.4.0

### Minor Changes

- 6a16fc4: Add video poster editing and previews, permanent gallery media indicators, and stable justified rows.
- bdebe74: Add media-type classification, per-type upload limits, and Sanity folder routing.
- 10b595f: Add a canonical video consumer URL builder and native playback component using original Sanity CDN files.
- ebd90fc: Add video poster lifecycle, poster-specific folders, consumer metadata, and
  version 2 transport claims bound to the owning video and source asset.
- c715ef6: Persist media classification and available technical video metadata on Payload media documents.
- 66e6595: Add the versioned HTTP upload transport protocol with durable claims and core-owned finalization.

### Patch Changes

- 3f446f0: Add the optional Cloudflare Worker upload runtime and safe project initializer.
- a06816a: Open the video poster frame selector through Payload's modal state and keep frame timestamps within the saved video duration.
- 2ccc956: Protect media referenced by historical Payload versions and preserve restored
  media metadata during native version restoration.
- 88859ba: Make external poster persistence and replay records atomic, serialize video version restores with poster writes, and fail closed when Sanity synchronization receives malformed or cross-tenant asset events. Sync now hydrates Sanity file assets as well as images.
- 65f1ca6: Use Cloudflare's paginated Workers Scripts search API in the generated deploy guard, return a stable error when Sanity responds with an untrusted asset document, and reject configurations that combine `upload.transport` with an active sync webhook and `sync.onDeleted: 'delete'` because direct transfers cannot be fenced by the Payload transaction.
- 50176b9: Harden media lifecycle authorization so caller-supplied Payload request context cannot impersonate a native version restore or bypass reference deletion protection.

## 0.3.4

### Patch Changes

- 25fbdc9: Release workflow only: remove an unused PostgreSQL service container. The integration check provisions the same pinned image as CI. No runtime change.

## 0.3.3

### Patch Changes

- 0827568: Test infrastructure only: integration tests fail when PostgreSQL is unavailable, refuse production-looking database hosts, and remove their test container on success, failure, and interruption. No runtime change.

## 0.3.2

### Patch Changes

- f1fc660: Shorten the README and move storage, media admin, reference, and asset lifecycle details into dedicated documentation with verified screenshots. Documentation only; no runtime change.

## 0.3.1

### Patch Changes

- 8fb595b: Harden populate and path handling flagged by CodeQL. Populate `extend` ignores `__proto__` keys and reads only own properties, so it can no longer change the returned object's prototype. Populate `exclude` traverses only own properties, so it cannot delete members of `Object.prototype`. Slash trimming for CDN origins, sync base paths, and media folder paths now runs in linear time instead of using quadratic regular expressions. No public API changes.

## 0.3.0

### Minor Changes

- 7fc83a4: Breaking (pre-1.0): rename `DefaultPopulateAsset` to `MediaAsset` without a compatibility alias. Replace the image-specific media type with `MediaAsset`, and remove the public narrowing guards. Re-export the canonical type from the Next.js consumer entry; `SanityImage` accepts `MediaAsset` directly and validates runtime values.

  Fix `cdnBaseUrl` handling: it is now the origin that serves Sanity assets in place of `https://cdn.sanity.io`. `buildSanityImageUrl()`, `createSanityImageLoader()`, and `SanityImage` move Sanity URLs to that origin, and they apply image transformations to URLs already on that origin.

  Fix the media detail preview so the replace and edit controls sit in their own row and never overlap the image, including very wide panoramas. The image keeps its aspect ratio inside the padded area.

## 0.2.2

### Patch Changes

- 4302f7b: Derive blurred Sanity thumbnails when image records have no stored LQIP.

## 0.2.1

### Fixed

- Export all admin components referenced by Payload's import map from `/admin`.
- Check admin import-map paths against public exports during `bun run build`.

## 0.2.0

### Breaking

- Move frontend consumer utilities to `/consumers` and Next.js integrations to `/consumers/next`; remove the superseded root and `/next` exports.

### Added

- Add framework-independent asset contracts and image URL utilities, with tree-shaking and dependency-isolation checks.

## 0.1.0

Initial release of `@klnap/payload-storage-sanity`.

### Features

- Payload plugin storing media on **Sanity** with **`sanity.asset`** JSON persistence.
- Admin edit view: **Asset | Metadata | References** tabs; optional sync in the sidebar.
- Optional webhooks and batch **reconcile** for upstream drift.
- SHA-1 upload deduplication (opt-in), reference integrity on delete, upload rollback on failed Payload saves.
- Populate presets **`default`** and **`full`**; optional `@klnap/payload-storage-sanity/consumers/next` for storefront images.
- Plugin-managed upload collections use **`upload.imageSizes: []`** — resized delivery via Sanity CDN.

### Changed

- Automatically discover upload collections without another storage adapter; `collections` now optionally selects explicit slugs.
- Configure logical `sanity-plugin-media` folder paths per collection with `collections.<slug>.folder` (default `Payload`). Existing shared assets keep their folder. Export folder helpers from `/folders` for standalone uploaders.
- **`dedupeUploads` defaults to `false`**. Set **`dedupeUploads: true`** on `sanityStorage()` to enable SHA-1 duplicate-upload protection (409 on create).
