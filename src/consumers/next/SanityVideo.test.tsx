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

  test('rewrites trusted Sanity poster URLs to the configured CDN origin', () => {
    const markup = renderToStaticMarkup(
      <SanityVideo asset={asset} cdnBaseUrl='https://media.example.com' />
    )
    expect(markup).toContain(
      'poster="https://media.example.com/images/project/dataset/poster-1200x800.jpg?auto=format"'
    )
  })

  test('omits untrusted poster URLs', () => {
    for (const url of [
      'http://127.0.0.1/admin',
      'https://example.com/images/project/dataset/poster.jpg',
      'https://cdn.sanity.io/files/project/dataset/poster.jpg',
      'https://attacker@cdn.sanity.io/images/project/dataset/poster.jpg',
    ]) {
      const unsafeAsset = {
        ...asset,
        poster: {
          ...asset.poster,
          asset: { ...asset.poster?.asset, url },
        },
      }
      expect(renderToStaticMarkup(<SanityVideo asset={unsafeAsset} />)).not.toContain('poster=')
    }
  })

  test('rejects loopback configured CDN origins', () => {
    for (const cdnBaseUrl of [
      'https://127.0.0.1',
      'https://localhost',
      'https://[::1]',
      'http://127.0.0.1',
    ]) {
      expect(renderToStaticMarkup(<SanityVideo asset={asset} cdnBaseUrl={cdnBaseUrl} />)).toBe('')
    }
  })
})
