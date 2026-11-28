import { describe, expect, test } from 'bun:test'
import { resolveMappedPopulateAsset } from '@/consumers/image'
import { toSanityImageProps } from '@/consumers/next/toSanityImageProps'

const defaultAsset = {
  id: 'media-1',
  url: 'https://cdn.sanity.io/images/demo/production/hero.jpg',
  alt: 'Hero',
  width: 1200,
  height: 800,
  focalX: 40,
  focalY: 60,
  lqip: 'data:image/jpeg;base64,abc',
}

describe('resolveMappedPopulateAsset', () => {
  test('returns null when asset is null', () => {
    expect(resolveMappedPopulateAsset(null, { url: 'image' })).toBeNull()
  })

  test('returns null when mapped url is missing', () => {
    expect(
      resolveMappedPopulateAsset({ image: '' }, { url: 'image', width: 'metadata.width' })
    ).toBeNull()
  })

  test('maps flat custom fields', () => {
    const custom = {
      image: 'https://cdn.example/custom.jpg',
      title: 'Custom alt',
      w: 640,
      h: 480,
    }

    const mapped = resolveMappedPopulateAsset(custom, {
      url: 'image',
      alt: 'title',
      width: 'w',
      height: 'h',
      id: 'image',
    })

    expect(mapped).toEqual({
      focalX: 50,
      focalY: 50,
      id: 'https://cdn.example/custom.jpg',
      url: 'https://cdn.example/custom.jpg',
      alt: 'Custom alt',
      width: 640,
      height: 480,
    })
  })

  test('maps nested custom fields', () => {
    const custom = {
      image: 'https://cdn.example/nested.jpg',
      metadata: {
        width: 1200,
        height: 800,
        blur: 'data:image/jpeg;base64,xyz',
      },
    }

    const mapped = resolveMappedPopulateAsset(custom, {
      url: 'image',
      width: 'metadata.width',
      height: 'metadata.height',
      lqip: 'metadata.blur',
    })

    expect(mapped).toEqual({
      focalX: 50,
      focalY: 50,
      id: '',
      url: 'https://cdn.example/nested.jpg',
      alt: null,
      width: 1200,
      height: 800,
      lqip: 'data:image/jpeg;base64,xyz',
    })
  })

  test('maps category, duration, poster, and focal coordinates without inferring playback support', () => {
    const posterAsset = {
      _id: 'image-poster',
      _type: 'sanity.imageAsset',
      url: 'https://cdn.sanity.io/images/demo/production/poster.jpg',
    }
    const custom = {
      video: 'https://cdn.sanity.io/files/demo/production/clip.mp4',
      metadata: {
        mediaType: 'video',
        duration: 12.5,
        poster: { asset: posterAsset, timestamp: 4.25 },
      },
      focal: { x: 25, y: 75 },
      mimeType: 'video/mp4',
    }

    const mapped = resolveMappedPopulateAsset(custom, {
      url: 'video',
      mediaType: 'metadata.mediaType',
      duration: 'metadata.duration',
      posterAsset: 'metadata.poster.asset',
      posterTimestamp: 'metadata.poster.timestamp',
      focalX: 'focal.x',
      focalY: 'focal.y',
    })

    expect(mapped).toMatchObject({
      mediaType: 'video',
      duration: 12.5,
      focalX: 25,
      focalY: 75,
      poster: { asset: posterAsset, timestamp: 4.25 },
    })
  })

  test('preserves each supported category and does not infer one from MIME type', () => {
    for (const mediaType of ['image', 'video', 'audio', 'file'] as const) {
      expect(
        resolveMappedPopulateAsset(
          {
            url: 'https://cdn.sanity.io/files/demo/production/asset',
            mediaType,
            mimeType: 'video/mp4',
          },
          { url: 'url', mediaType: 'mediaType' }
        )?.mediaType
      ).toBe(mediaType)
    }

    expect(
      resolveMappedPopulateAsset(
        { url: 'https://cdn.sanity.io/files/demo/production/asset', mimeType: 'video/mp4' },
        { url: 'url', mediaType: 'mediaType' }
      )?.mediaType
    ).toBeUndefined()
  })

  test('does not mutate the source asset', () => {
    const custom = {
      image: 'https://cdn.example/keep.jpg',
      metadata: { width: 100 },
    }
    const snapshot = JSON.stringify(custom)

    resolveMappedPopulateAsset(custom, {
      url: 'image',
      width: 'metadata.width',
    })

    expect(JSON.stringify(custom)).toBe(snapshot)
  })

  test('feeds the existing toSanityImageProps path like a default populated asset', () => {
    const custom = {
      image: defaultAsset.url,
      caption: defaultAsset.alt,
      metadata: {
        width: defaultAsset.width,
        height: defaultAsset.height,
      },
      focal: { x: defaultAsset.focalX, y: defaultAsset.focalY },
      lqip: defaultAsset.lqip,
    }

    const mapped = resolveMappedPopulateAsset(custom, {
      url: 'image',
      alt: 'caption',
      width: 'metadata.width',
      height: 'metadata.height',
      focalX: 'focal.x',
      focalY: 'focal.y',
      lqip: 'lqip',
      id: 'image',
    })

    const fromMapped = toSanityImageProps(mapped)
    const fromDefault = toSanityImageProps(defaultAsset)

    expect(fromMapped).toEqual(fromDefault)
  })

  test('does not derive image props for a mapped Sanity file URL', () => {
    const mapped = resolveMappedPopulateAsset(
      { file: 'https://cdn.sanity.io/files/demo/production/photo.jpg' },
      { url: 'file' }
    )

    expect(toSanityImageProps(mapped)).toBeNull()
  })
})
