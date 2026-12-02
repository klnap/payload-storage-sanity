# Frontend media

Import Next.js components from `@klnap/payload-storage-sanity/consumers/next`. The relationship must be populated with the normalized Payload asset shape; an unpopulated relationship ID cannot render. The framework-neutral `/consumers` entry exports `buildSanityImageUrl` and `buildSanityVideoUrl`. Five normalized types are exported: `Asset`, `ImageAsset`, `VideoAsset`, `AudioAsset`, and `FileAsset`. Runtime dispatch uses MIME metadata; audio and generic files fall back rather than rendering as images or videos. The normalized `Asset` represents an image, video, audio file or other file, independent of collection name. The full Sanity documents remain in `sanity.asset` and `poster.sanity.asset` on the Payload record.

## Image

```tsx
import { SanityImage } from '@klnap/payload-storage-sanity/consumers/next'

<SanityImage asset={image} sizes="(max-width: 768px) 100vw, 50vw" />
```

`SanityImage` derives dimensions, alt text, focal position and LQIP from the normalized asset when available. It uses Next.js image sizing and the Sanity CDN loader; `sizes` and `quality` affect image requests. Payload applies an editor-authored crop to the stored file before upload. The frontend does not apply that crop again; the saved focal point is used for CSS positioning, not another CDN crop. Standard Next.js image props are forwarded, except source properties managed by the component. Use `fill` only inside a parent with a defined size and positioning. `fallback` handles absent, invalid or failed media; `fallback={null}` disables it.

A global custom loader is available from `@klnap/payload-storage-sanity/consumers/next/loader`. A global Next.js loader also affects unrelated `next/image` usages in the application. Component-level CDN origin overrides are supported through `cdnBaseUrl`.

## Video

```tsx
import { SanityVideo } from '@klnap/payload-storage-sanity/consumers/next'

<SanityVideo asset={video} preload="none" controls />
<SanityVideo asset={video} mode="background" />
```

The default `mode="player"` selects `next-video/player`. `mode="background"` selects `next-video/background-player`. Player mode defaults to controls on, autoplay off, muted off, loop off and inline playback. BackgroundPlayer uses its native background behavior (muted autoplay, loop and inline playback); an explicit supported native value overrides a default. Background mode does not expose ordinary player controls. Browsers may reject autoplay, and the component does not coordinate or pause offscreen videos. Respect reduced-motion preferences and provide application-level controls when motion is meaningful.

The video file and poster are separate requests. `preload="none"` controls video preload; it does not prevent a browser request caused by autoplay or playback. A managed Sanity poster is rendered through `SanityImage` and accepts its image options:

```tsx
<SanityVideo
  asset={video}
  preload="none"
  poster={{ sizes: '100vw', quality: 85, loading: 'lazy' }}
/>
```

Poster precedence is consumer-provided `slot="poster"` child, explicit native poster URL or `StaticImageData`, then the stored Sanity poster. A managed poster uses responsive image transformations; a native poster URL does not. `posterFetchPriority` is forwarded where supported. The poster frame timestamp is stored in the Payload record and uses the video's focal point. Ordinary Content Lake video is a downloadable file without adaptive bitrate streaming or transcoding. Browser codec and seeking behavior depend on the uploaded file and browser.

## Mixed media and layout

```tsx
import { SanityImageOrVideo } from '@klnap/payload-storage-sanity/consumers/next'

<SanityImageOrVideo
  asset={media}
  fill
  sizes="(max-width: 768px) 100vw, 33vw"
  quality={85}
  image={{ quality: 90 }}
  video={{ mode: 'background', poster: { quality: 75, sizes: '50vw' } }}
/>
```

Only the selected image or video branch renders. Audio, generic files, null and unsupported media use the fallback. Shared `fill`, `sizes` and `quality` apply to the image and managed poster; branch options override shared values. Undefined overrides inherit; explicit `false` is retained. Image options do not configure video playback. Video `sizes` and `quality` affect only a managed poster, not the encoded video.

For fill, the parent must establish dimensions and positioning. The media fills that area with `cover` by default; `objectFit`, `style.objectFit` and `style.objectPosition` can adjust presentation. Stored focal coordinates are used for cover framing. Keep card, hero and overlay markup in the application:

```tsx
<article style={{ overflow: 'hidden', borderRadius: '0.75rem' }}>
  <div style={{ position: 'relative', aspectRatio: '4 / 3' }}>
    <SanityImageOrVideo asset={event.media} fill sizes="(max-width: 768px) 100vw, 33vw" video={{ mode: 'background' }} />
  </div>
  <div style={{ padding: '1rem' }}><h3>{event.title}</h3><p>{event.description}</p></div>
</article>
```

Images are optimized by the Sanity CDN; Next.js selects the responsive candidate. Video is delivered as the stored Sanity file. Browser caches, network, codec support and autoplay policy affect observed performance. See [measured frontend observations](./performance.md).
