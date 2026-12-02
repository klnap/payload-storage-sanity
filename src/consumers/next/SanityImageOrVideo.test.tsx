import { describe, expect, test } from 'bun:test'
import type { ReactElement } from 'react'
import type { Asset, ImageAsset, VideoAsset } from '@/consumers/assets'
import { SanityImage } from './SanityImage/SanityImage'
import { SanityImageOrVideo } from './SanityImageOrVideo'

const image: ImageAsset = {
  id: 'image',
  url: 'https://cdn.sanity.io/images/project/dataset/image-1000x800.jpg',
  mimeType: 'image/jpeg',
  filename: 'image.jpg',
  filesize: 4000,
  title: null,
  alt: null,
  caption: null,
  credit: null,
  focalX: 50,
  focalY: 50,
  width: 1000,
  height: 800,
  poster: null,
}

const video: VideoAsset = {
  ...image,
  id: 'video',
  url: 'https://cdn.sanity.io/files/project/dataset/video.mp4',
  mimeType: 'video/mp4',
  poster: { url: 'https://cdn.sanity.io/images/project/dataset/poster-800x600.jpg' },
}

const readProps = <T,>(element: unknown) => (element as ReactElement<T>).props

describe('SanityImageOrVideo', () => {
  test('dispatches only the image branch and lets image options override shared presentation', () => {
    const result = SanityImageOrVideo({
      asset: image,
      fill: true,
      sizes: '33vw',
      quality: 85,
      image: { fill: false, sizes: '100vw', quality: 90 },
      video: { mode: 'background', autoPlay: true },
    })

    expect((result as ReactElement).type).toBe(SanityImage)
    expect(
      readProps<{ fill: boolean; sizes: string; quality: number; asset: Asset }>(result)
    ).toMatchObject({
      asset: image,
      fill: false,
      sizes: '100vw',
      quality: 90,
    })
  })

  test('dispatches the selected native video mode and inherits poster options', () => {
    const result = SanityImageOrVideo({
      asset: video,
      fill: true,
      sizes: '33vw',
      quality: 85,
      video: {
        mode: 'background',
        fill: false,
        poster: { sizes: '50vw', quality: 75 },
      },
    })

    expect((result as ReactElement).type).toMatchObject({ $$typeof: Symbol.for('react.lazy') })
    const props = readProps<{
      props: {
        asset: Asset
        mode: string
        fill: boolean
        poster: { sizes: string; quality: number }
      }
      posterDefaults: { sizes: string; quality: number }
    }>(result)
    expect(props.props).toMatchObject({
      asset: video,
      mode: 'background',
      fill: false,
      poster: { sizes: '50vw', quality: 75 },
    })
    expect(props.posterDefaults).toMatchObject({ sizes: '33vw', quality: 85 })
  })

  test('does not render unsupported audio assets', () => {
    const fallback = <span>Unsupported media</span>
    const result = SanityImageOrVideo({
      asset: { ...image, mimeType: 'audio/mpeg' } as Asset,
      fallback,
    })
    expect(result).toBe(fallback)
  })
})
