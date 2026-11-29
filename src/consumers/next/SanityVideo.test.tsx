import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import type { MediaAsset } from '@/consumers/assets'
import { SanityVideo } from './SanityVideo'

const asset: MediaAsset = {
  id: 'clip',
  url: 'https://cdn.sanity.io/files/project/dataset/clip.mp4',
  mediaType: 'video',
  focalX: 25,
  focalY: 75,
  alt: null,
  poster: {
    asset: {
      _id: 'image-poster',
      _type: 'sanity.imageAsset',
      url: 'https://cdn.sanity.io/images/project/dataset/poster-1200x800.jpg',
    } as unknown as NonNullable<MediaAsset['poster']>['asset'],
    timestamp: 4,
  },
}

describe('SanityVideo', () => {
  test('renders native playback with the owned poster and shared focal point', () => {
    const markup = renderToStaticMarkup(<SanityVideo asset={asset} controls objectFit='cover' />)
    expect(markup).toContain('src="https://cdn.sanity.io/files/project/dataset/clip.mp4"')
    expect(markup).toContain(
      'poster="https://cdn.sanity.io/images/project/dataset/poster-1200x800.jpg?auto=format"'
    )
    expect(markup).toContain('object-fit:cover;object-position:25% 75%')
  })

  test('preserves the full composition by default and rejects non-video assets', () => {
    expect(renderToStaticMarkup(<SanityVideo asset={asset} />)).toContain('object-fit:contain')
    expect(renderToStaticMarkup(<SanityVideo asset={{ ...asset, mediaType: 'image' }} />)).toBe('')
  })
})
