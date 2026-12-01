# Asset population

Populated upload relationships use one normalized `Asset` contract by default. It works with any
configured Payload upload collection and uses Payload's `mimeType` as the format source. The response
does not add `type`, `mediaType`, a second `metadata` object, or a separately stored video duration.

Import the types from `@klnap/payload-storage-sanity/consumers` or from
`@klnap/payload-storage-sanity/consumers/next` in Next.js code.

## Population behavior

The `default` preset normalizes eligible populated upload relationships when a CDN URL is available.
The relation must be populated (`depth` greater than zero); depth-zero reads remain relationship IDs.
Direct REST reads and admin reads keep Payload's native document shape. `populate.preset: 'full'`
opts out of normalization and keeps the native Payload shape for populated relationships as well.
Explicit Payload `populate` selections also keep native fields. Local API reads use the default preset
unless `localPopulate: false` is set.

| Read or option | Result |
| --- | --- |
| Populated relation with a resolvable URL | Normalized `Asset` |
| Depth-zero relation | Relationship ID |
| Direct REST read, REST collection list, or Local API `findByID` | Native Payload document |
| Unauthenticated Local API `find` with local population enabled | Normalized `Asset` when a URL resolves |
| Authenticated requests and explicit `populate` selections | Native Payload document |
| No resolvable CDN URL | Field-filtered native Payload document |
| `preset: 'full'` | Native Payload document |
| Local API with `localPopulate: false` | Native Payload document |

REST nested population and Local API relationship population are supported. Full Sanity snapshots
remain under `sanity.asset` and `poster.sanity.asset` in the native document. These snapshot fields
are readable by users allowed through Payload's native admin access check or by trusted Local API
reads using access override; they are not included in the normalized response.

## Normalized response

The shape is flat and keeps Payload's native upload fields at the root. Image dimensions and
aspect ratio are presentation values; aspect ratio is calculated from the selected width and height.
The optional poster belongs to its video and contains only a public image URL and presentation data.
The source timestamp is kept in the native document as `poster.timestamp` and is omitted from the
frontend response.

```ts
import type { SanityImagePalette } from '@klnap/payload-storage-sanity/consumers'

export type AssetText = string | Record<string, string | null> | null

export type AssetImagePresentation = {
  width?: number
  height?: number
  aspectRatio?: number
  lqip?: string
  palette?: SanityImagePalette
  blurHash?: string
  thumbHash?: string
}

export type AssetPoster = { url: string } & AssetImagePresentation

export type Asset = {
  id: string | number
  url: string
  filename: string | null
  mimeType: string | null
  filesize: number | null
  title: string | null
  alt: AssetText
  caption: AssetText
  credit: AssetText
  focalX: number
  focalY: number
  poster: AssetPoster | null
} & AssetImagePresentation
```

`ImageAsset`, `VideoAsset`, `AudioAsset`, and `FileAsset` are type-only specializations for callers
that already know the MIME family. `FileAsset` accepts a known MIME string for generic files. No runtime type property is added. Files and media with unknown
dimensions omit `width`, `height`, and `aspectRatio`. A video does not expose a separately persisted
duration; browser playback reads duration from the media source. Sanity's complete source snapshot
may still contain provider-supplied values.

The default projection includes LQIP when available. Set `populate.includeImageDetails: true` to
include image palette, BlurHash, and ThumbHash for the primary image and poster. Full snapshots,
including EXIF and location data, remain available only in the native document under the configured
field access rules.

## Native persistence

Payload's `filename`, `mimeType`, `filesize`, `width`, `height`, `url`, `thumbnailURL`, `focalX`, and
`focalY` remain the native upload fields and source of truth. Sanity data is stored separately in
`sanity.asset`; poster ownership is represented by `poster.sanity.asset`, with the source frame in
`poster.timestamp`. No top-level `metadata` group or stored category/duration duplicates Payload or
Sanity values.

New video uploads and physical crops persist the display dimensions of the saved file in
Payload's native `width` and `height`. For existing PostgreSQL databases, the
[upgrade guide](./migrations/postgres-upgrade.md) covers the dimension backfill, poster migration,
drafts, and versions.

## Configuration

```ts
sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  populate: {
    preset: 'default',
    localPopulate: false,
  },
})
```

Override a collection with the native shape:

```ts
sanityStorage({
  projectId: process.env.SANITY_PROJECT_ID!,
  dataset: process.env.SANITY_DATASET!,
  token: process.env.SANITY_API_TOKEN!,
  collections: {
    library: { populate: { preset: 'full' } },
  },
})
```

The `localPopulate` default is `true` for the normalized preset and `false` for `full`. Use Payload's
explicit `populate` selection when a particular relation needs native fields. See
[configuration and public API](./configuration.md#populate-behavior) and
[frontend consumers](./consumers.md).


## Explicit selection helpers

Import `fullPopulate()` from the package root to build a native Payload field selection for
a media slug. `createPopulate(defaults)` returns a reusable selection builder. Both accept
`extend` for fields to select and `exclude` for field names or dot paths to omit from the
selection. They return a selection object, and the request still follows Payload field access.

```ts
import { createPopulate, fullPopulate } from '@klnap/payload-storage-sanity'

export const articlePopulate = { media: fullPopulate() }

const buildGalleryPopulate = createPopulate({ extend: { caption: true } })
export const galleryPopulate = {
  media: buildGalleryPopulate({ exclude: ['thumbnailURL'] }),
}
```

Pass one of these objects as the Payload query's `populate` option. Replace `media` with
the slug of your upload collection.
