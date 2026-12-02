import { describe, expect, test } from 'bun:test'
import type { ReactElement } from 'react'
import type { Asset } from '@/consumers/assets'
import { SanityImage } from './SanityImage/SanityImage'
import { renderSanityVideo } from './SanityVideo'
import { SanityVideoPlayer } from './SanityVideoPlayer'

const asset: Asset = {
  id: 'clip',
  url: 'https://cdn.sanity.io/files/project/dataset/clip.mp4',
  mimeType: 'video/mp4',
  filename: 'clip.mp4',
  filesize: 5000,
  title: null,
  caption: null,
  credit: null,
  width: 1920,
  height: 1080,
  focalX: 25,
  focalY: 75,
  alt: null,
  poster: {
    url: 'https://cdn.sanity.io/images/project/dataset/poster-1200x800.jpg',
    width: 1200,
    height: 800,
    timestamp: 4,
  },
}

function elementProps<T>(value: unknown) {
  return (value as ReactElement<T>).props
}

describe('SanityVideo configuration', () => {
  test('selects the ordinary player by default and configures a responsive managed poster', () => {
    const result = renderSanityVideo({ asset, objectFit: 'cover' })
    expect((result as ReactElement).type).toBe(SanityVideoPlayer)

    const props = elementProps<{
      src: string
      controls: boolean
      preload: string
      autoPlay: boolean
      muted: boolean
      loop: boolean
      playsInline: boolean
      poster: string | undefined
      posterSlot: ReactElement
      style: React.CSSProperties
    }>(result)
    expect(props.src).toBe('https://cdn.sanity.io/files/project/dataset/clip.mp4')
    expect(props.controls).toBe(true)
    expect(props.preload).toBe('none')
    expect(props.autoPlay).toBe(false)
    expect(props.muted).toBe(false)
    expect(props.loop).toBe(false)
    expect(props.playsInline).toBe(true)
    expect(props.poster).toBeUndefined()
    expect(props.style.objectFit).toBe('cover')
    expect(props.style.objectPosition).toBe('25% 75%')
    expect(props.posterSlot.props.slot).toBe('poster')
    expect(props.posterSlot.props.children.type).toBe(SanityImage)
    expect(props.posterSlot.props.children.props.fill).toBe(true)
  })

  test('selects BackgroundPlayer and preserves explicit false overrides', () => {
    const result = renderSanityVideo({
      asset,
      mode: 'background',
      autoPlay: false,
      muted: false,
      loop: false,
      preload: 'metadata',
      fill: true,
    })
    expect((result as ReactElement).type).toMatchObject({ $$typeof: Symbol.for('react.lazy') })

    const props = elementProps<{
      autoPlay: boolean
      muted: boolean
      loop: boolean
      preload: string
      poster: string | undefined
      posterContent: ReactElement
      style: React.CSSProperties
    }>(result)
    expect(props.autoPlay).toBe(false)
    expect(props.muted).toBe(false)
    expect(props.loop).toBe(false)
    expect(props.preload).toBe('metadata')
    expect(props.poster).toBeUndefined()
    expect(props.posterContent.props.className).toBe('pss-managed-video-poster')
    expect(props.style.width).toBe('100%')
    expect(props.style.height).toBe('100%')
  })

  test('applies shared poster options before explicit poster options', () => {
    const result = renderSanityVideo(
      { asset, poster: { quality: 75, sizes: '50vw', fill: false } },
      null,
      { quality: 85, sizes: '100vw' }
    )
    const props = elementProps<{ posterSlot: ReactElement }>(result)
    const imageProps = elementProps<{ quality: number; sizes: string; fill: boolean }>(
      props.posterSlot.props.children
    )
    expect(imageProps).toMatchObject({ quality: 75, sizes: '50vw', fill: false })
  })

  test('keeps explicit native poster URLs and rejects non-video assets', () => {
    const result = renderSanityVideo({ asset, poster: '/manual.jpg' })
    expect(elementProps<{ poster: string }>(result).poster).toBe('/manual.jpg')
    expect(renderSanityVideo({ asset: { ...asset, mimeType: 'image/jpeg' } })).toBeNull()
  })

  test('rewrites stored poster origins and safely omits untrusted posters', () => {
    const result = renderSanityVideo({ asset, cdnBaseUrl: 'https://media.example.com' })
    const props = elementProps<{ posterSlot: ReactElement }>(result)
    const posterAsset = elementProps<{ asset: Asset }>(props.posterSlot.props.children).asset
    expect(posterAsset.url).toBe(
      'https://media.example.com/images/project/dataset/poster-1200x800.jpg?auto=format'
    )

    const unsafe = {
      ...asset,
      poster: {
        ...asset.poster,
        url: 'https://attacker@example.com/images/p.jpg',
      },
    }
    const withoutPoster = renderSanityVideo({ asset: unsafe })
    expect(
      elementProps<{ poster: string | undefined; posterSlot: unknown }>(withoutPoster)
    ).toMatchObject({
      poster: undefined,
      posterSlot: undefined,
    })
  })
})
