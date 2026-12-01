# Frontend integration

The consumer entrypoints work with assets stored by the plugin. Start with a populated
relationship and make sure your response has the [normalized Asset shape](./media-population.md).
At depth zero, a relationship contains an ID. Check the response before passing it to a
component, especially when using generated Payload types or explicit populate selections.

## Public consumer API

| Package subpath | Exports |
| --- | --- |
| `/consumers` | `buildSanityImageUrl`, `buildSanityVideoUrl` |
| `/consumers/next` | `SanityImage`, `SanityVideo`, `createSanityImage`, `createSanityImageLoader`, `sanityImageLoader` |
| `/consumers/next/loader` | Default Next.js image loader |

Both consumer entrypoints export `Asset`, `ImageAsset`, `VideoAsset`, `AudioAsset`, `FileAsset`,
`AssetText`, `AssetImagePresentation`, `AssetPoster`, `SanityImagePalette`,
`SanityImageAssetMapping`, and `SanityImageAssetPath`. The URL entrypoint also exports
`SanityAssetReference`, `SanityImageSource`, and `BuildSanityImageUrlOptions`. The Next.js
entrypoint also exports `SanityImageProps`, `SanityVideoProps`, `CreateSanityImageOptions`,
and `CreateSanityImageLoaderOptions`.

## Next.js

`SanityImage` accepts a populated `Asset` directly and keeps runtime image validation inside the
component:

```tsx
import {
  SanityImage,
  type Asset,
} from '@klnap/payload-storage-sanity/consumers/next'

export function ArticleCover({ image }: { image: Asset }) {
  return (
    <SanityImage
      asset={image}
      sizes='(max-width: 768px) 100vw, 50vw'
    />
  )
}
```

Next.js supplies responsive widths. The component's scoped loader adds the requested width and quality
to supported Sanity image URLs; Sanity performs the transformations. When called directly, the loader
leaves other URL types unchanged.
The component uses intrinsic dimensions when available, forwards alt text, applies focal positioning
with CSS, and uses LQIP when available. Missing dimensions use `fill`; missing, invalid, or non-image
assets use the `fallback` prop. Pass `fallback={null}` to render nothing.

To serve Sanity assets from a custom origin, such as a proxy you operate, pass `cdnBaseUrl` to one component. Sanity URLs (on `cdn.sanity.io` or the configured origin) move to that origin; unrelated URLs stay unchanged:

```tsx
import { SanityImage, type Asset } from '@klnap/payload-storage-sanity/consumers/next'

export function ArticleCover({ image }: { image: Asset }) {
  return <SanityImage asset={image} cdnBaseUrl='https://images.example.com' sizes='100vw' />
}
```

For the default Sanity CDN, Next.js can use the package's default loader entry directly:

```ts
export { default } from '@klnap/payload-storage-sanity/consumers/next/loader'
```

```ts
// next.config.ts
export default {
  images: {
    loader: 'custom',
    loaderFile: './sanity-image-loader.ts',
  },
}
```

A global custom loader affects every `next/image`; other providers will not use Next.js's built-in
optimization. For a custom CDN host, configure `loaderFile` with `createSanityImageLoader`:

```ts
// sanity-image-loader.ts
import { createSanityImageLoader } from '@klnap/payload-storage-sanity/consumers/next'

export default createSanityImageLoader({ cdnBaseUrl: 'https://images.example.com' })
```

Keep the loader scoped to `SanityImage` when the application uses mixed image providers.

### Hero image

Supply a positioned container with an aspect ratio when using `fill`. The component applies
the saved focal coordinates with CSS. Use `preload` when this is the page's main image.

```tsx
import { SanityImage, type ImageAsset } from '@klnap/payload-storage-sanity/consumers/next'

export function HeroImage({ image }: { image: ImageAsset }) {
  return (
    <div style={{ position: 'relative', aspectRatio: '16 / 9' }}>
      <SanityImage asset={image} fill sizes="100vw" preload />
    </div>
  )
}
```

### Native video

`SanityVideo` renders a native `<video>` element from the stored Sanity file URL. It accepts the same
canonical `Asset`, validates video and poster URLs internally, and uses the confirmed poster when
available. In cover mode, both use the document's shared focal coordinates.

```tsx
import { SanityVideo, type Asset } from '@klnap/payload-storage-sanity/consumers/next'

export function Hero({ video }: { video: Asset }) {
  return (
    <SanityVideo
      asset={video}
      objectFit='cover'
      style={{ display: 'block', width: '100%', aspectRatio: '16 / 9' }}
      autoPlay
      muted
      loop
      playsInline
    />
  )
}
```

The component uses browser playback of the stored file. Sanity file assets do not provide adaptive
streaming or guarantee that a particular browser can play a codec. `cdnBaseUrl` applies to validated
Sanity video and poster paths; image transformation parameters are never added to a video URL. This
component uses native HTML and does not require a video framework.

For framework-independent rendering, `buildSanityVideoUrl()` resolves and validates the stored video
file URL. It returns `null` for unsupported or malformed assets:

```tsx
import { buildSanityVideoUrl, type Asset } from '@klnap/payload-storage-sanity/consumers'

export function InlineVideo({ asset }: { asset: Asset }) {
  const src = buildSanityVideoUrl(asset, 'https://media.example.com')
  return src ? <video src={src} controls playsInline /> : null
}
```

The second argument is an optional trusted CDN origin. For a product video, use
`<SanityVideo asset={video} controls playsInline preload="metadata" />` to show the selected
poster and let the visitor start playback. You can pass native video attributes and children
such as a captions `<track>`. A page that needs adaptive bitrate requires a streaming service,
such as the separately managed [Sanity Media Library video service](https://www.sanity.io/docs/media-library/working-with-video).

### Mixed gallery

The package exposes separate image and video components. Branch on the populated asset's MIME
type to compose a gallery that also supports audio and downloads. Type imports describe the
response. They do not validate an arbitrary API payload.

```tsx
import { SanityImage, SanityVideo, type Asset } from '@klnap/payload-storage-sanity/consumers/next'

export function MediaGallery({ assets }: { assets: Asset[] }) {
  return (
    <ul>
      {assets.map((asset) => (
        <li key={asset.id}>
          {asset.mimeType?.startsWith('image/') ? (
            <SanityImage asset={asset} sizes="(max-width: 720px) 100vw, 33vw" />
          ) : asset.mimeType?.startsWith('video/') ? (
            <SanityVideo asset={asset} controls playsInline preload="metadata" />
          ) : asset.mimeType?.startsWith('audio/') ? (
            <audio src={asset.url} controls preload="none" />
          ) : (
            <a href={asset.url}>{asset.title ?? asset.filename ?? 'Open file'}</a>
          )}
        </li>
      ))}
    </ul>
  )
}
```

### Custom response shapes

For application-owned response shapes, pass `assetMapping` with dot-separated paths:

```tsx
import { createSanityImage } from '@klnap/payload-storage-sanity/consumers/next'

type HeroResponse = {
  asset: { url: string; metadata: { width: number; height: number } }
  description: string
}

const ArticleImage = createSanityImage<HeroResponse>({
  assetMapping: {
    url: 'asset.url',
    width: 'asset.metadata.width',
    height: 'asset.metadata.height',
    alt: 'description',
  },
})

export function ArticleHero({ hero }: { hero: HeroResponse }) {
  return <ArticleImage asset={hero} sizes="100vw" />
}
```

The mapped URL must resolve to a supported Sanity image CDN path. Mapping describes the field layout;
it does not turn a file into an image.

## Framework-independent Image URLs

Use `buildSanityImageUrl` when an application needs a transformed URL without rendering `SanityImage`:

```ts
import { buildSanityImageUrl, type ImageAsset } from '@klnap/payload-storage-sanity/consumers'

export function cardImageUrl(image: ImageAsset) {
  return buildSanityImageUrl(image, {
    width: 960,
    height: 540,
    fit: 'crop',
    quality: 80,
  })
}
```

It accepts a populated asset, a full media document, a URL, or a Sanity asset reference. Options include
`width`, `height`, `fit`, `quality`, a pixel `rect`, `autoFormat`, `cdnBaseUrl`, and `client`. Stored Sanity
image URLs need no client. A bare image asset reference without a URL requires a `SanityClient`, such as
one created by `createSanityClient()` from `@klnap/payload-storage-sanity/client`.

Supported Sanity image URLs receive the requested parameters and `auto=format` by default. File URLs get
no image parameters. When `cdnBaseUrl` is set, Sanity URLs (stored or built) move to that origin. The function returns `null` when it cannot resolve a URL; a bare image reference
without a client throws. It does not infer focal coordinates.
