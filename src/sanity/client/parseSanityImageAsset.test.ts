import { describe, expect, test } from 'bun:test'

import { parseSanityAsset, parseSanityImageAsset } from '@/sanity/client'

describe('parseSanityImageAsset', () => {
  const valid = {
    _id: 'image-abc123-800x600-jpg',
    _type: 'sanity.imageAsset',
    assetId: 'abc123',
    extension: 'jpg',
    mimeType: 'image/jpeg',
    originalFilename: 'pic.jpg',
    path: 'images/demo/abc123-800x600.jpg',
    sha1hash: 'abc123hash',
    size: 1024,
    url: 'https://cdn.sanity.io/images/demo/production/abc123-800x600.jpg',
  }

  test('accepts a valid Sanity image asset document', () => {
    const parsed = parseSanityImageAsset(valid)
    expect(parsed).not.toBeNull()
    expect(parsed?._id).toBe('image-abc123-800x600-jpg')
    expect(parsed?.assetId).toBe('abc123')
  })

  test('parses full metadata including palette, LQIP, geolocation, and EXIF', () => {
    const full = {
      ...valid,
      metadata: {
        dimensions: { width: 800, height: 600, aspectRatio: 1.33 },
        lqip: 'data:image/jpeg;base64,123',
        blurHash: 'VKQJcdog',
        palette: {
          dominant: { background: '#000', foreground: '#fff', population: 1, title: '#fff' },
        },
        location: { _type: 'geopoint', lat: 52.1, lng: 21.0, alt: 100 },
        exif: { Make: 'Nikon' },
      },
    }

    const parsed = parseSanityImageAsset(full)
    expect(parsed?.metadata?.dimensions?.width).toBe(800)
    expect(parsed?.metadata?.location?.lat).toBe(52.1)
    expect(parsed?.metadata?.location?.alt).toBe(100)
    expect(parsed?.metadata?.palette?.dominant?.background).toBe('#000')
  })

  test('rejects invalid shapes', () => {
    expect(parseSanityImageAsset(null)).toBeNull()
    expect(parseSanityImageAsset({})).toBeNull()
    expect(parseSanityImageAsset({ _id: 'not-an-image' })).toBeNull()
  })

  test('rejects metadata with invalid palette swatch fields', () => {
    const invalid = {
      ...valid,
      metadata: {
        palette: {
          dominant: { background: 123 }, // background must be string
        },
      },
    }
    expect(parseSanityImageAsset(invalid)).toBeNull()
  })

  test('rejects metadata with invalid geolocation coordinates', () => {
    const invalid = {
      ...valid,
      metadata: {
        location: { lat: 'invalid', lng: 'invalid' },
      },
    }
    expect(parseSanityImageAsset(invalid)).toBeNull()
  })

  test('accepts EXIF metadata with serialized Buffer fields from Sanity upload', () => {
    const withExif = {
      ...valid,
      metadata: {
        exif: {
          _type: 'sanity.imageExifMetadata',
          ColorSpace: 65535,
          ExifVersion: { data: [48, 50, 49, 48], type: 'Buffer' },
        },
      },
    }
    expect(parseSanityImageAsset(withExif)).not.toBeNull()
  })

  test('parses available technical metadata on a Sanity file asset', () => {
    const parsed = parseSanityAsset({
      _id: 'file-video-mp4',
      _type: 'sanity.fileAsset',
      assetId: 'video',
      extension: 'mp4',
      mimeType: 'video/mp4',
      path: 'files/video.mp4',
      sha1hash: 'hash',
      size: 1024,
      url: 'https://cdn.sanity.io/files/demo/production/video.mp4',
      metadata: {
        dimensions: { width: 1920, height: 1080, aspectRatio: 16 / 9 },
        duration: 12.5,
      },
    })

    expect(parsed?._type).toBe('sanity.fileAsset')
    if (parsed?._type === 'sanity.fileAsset') {
      expect(parsed.metadata).toEqual({
        dimensions: { width: 1920, height: 1080, aspectRatio: 16 / 9 },
        duration: 12.5,
      })
    }
  })

  test('accepts file assets with unavailable technical metadata', () => {
    expect(
      parseSanityAsset({
        _id: 'file-video-mp4',
        _type: 'sanity.fileAsset',
        assetId: 'video',
        extension: 'mp4',
        mimeType: 'video/mp4',
        path: 'files/video.mp4',
        sha1hash: 'hash',
        size: 1024,
        url: 'https://cdn.sanity.io/files/demo/production/video.mp4',
      })
    ).toMatchObject({ _type: 'sanity.fileAsset' })
  })
})
