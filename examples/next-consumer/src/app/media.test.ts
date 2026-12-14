import { describe, expect, it } from 'bun:test'
import { readPlaygroundMedia } from './media'

const asset = {
  id: 'asset-1',
  url: 'https://cdn.sanity.io/files/example/dataset/asset.mp4',
  mimeType: 'video/mp4',
}

describe('readPlaygroundMedia', () => {
  it('normalizes populated image and video values from an untrusted Payload response', () => {
    const media = readPlaygroundMedia({
      image: {
        ...asset,
        id: 'image-1',
        url: 'https://cdn.sanity.io/images/p/d/i.jpg',
        mimeType: 'image/jpeg',
        focalX: 24,
        width: 1280,
        height: 1600,
        lqip: 'data:image/jpeg;base64,abc',
      },
      video: {
        ...asset,
        focalY: 72,
        poster: {
          url: 'https://cdn.sanity.io/images/p/d/p.jpg',
          width: 640,
          height: 360,
          lqip: 'data:image/jpeg;base64,xyz',
        },
      },
    })

    expect(media.image?.mimeType).toBe('image/jpeg')
    expect(media.image).toMatchObject({
      focalX: 24,
      width: 1280,
      height: 1600,
      lqip: 'data:image/jpeg;base64,abc',
    })
    expect(media.video?.mimeType).toBe('video/mp4')
    expect(media.video?.focalY).toBe(72)
    expect(media.video?.poster).toEqual({
      url: 'https://cdn.sanity.io/images/p/d/p.jpg',
      width: 640,
      height: 360,
      lqip: 'data:image/jpeg;base64,xyz',
    })
  })

  it('does not render files, unresolved relationships, or malformed records as visual media', () => {
    expect(
      readPlaygroundMedia({ image: { id: 8 }, video: { ...asset, mimeType: 'application/pdf' } })
    ).toEqual({
      image: null,
      video: null,
    })
    expect(readPlaygroundMedia(null)).toEqual({ image: null, video: null })
    expect(readPlaygroundMedia({ image: [], video: null })).toEqual({ image: null, video: null })
  })

  it('defaults invalid focal coordinates and omits invalid dimensions', () => {
    const media = readPlaygroundMedia({
      image: { ...asset, mimeType: 'image/webp', focalX: 120, focalY: Number.NaN, width: 'wide' },
    })
    expect(media.image?.focalX).toBe(50)
    expect(media.image?.focalY).toBe(50)
    expect(media.image?.width).toBeUndefined()
  })

  it('omits zero and negative optional geometry without discarding the media record', () => {
    const media = readPlaygroundMedia({
      image: {
        ...asset,
        mimeType: 'image/webp',
        width: 0,
        height: -1,
        aspectRatio: 0,
        filesize: -8,
        poster: { url: 'https://cdn.sanity.io/images/p/d/p.jpg', width: 0, height: -1 },
      },
    })

    expect(media.image).not.toBeNull()
    expect(media.image?.width).toBeUndefined()
    expect(media.image?.height).toBeUndefined()
    expect(media.image?.aspectRatio).toBeUndefined()
    expect(media.image?.filesize).toBeNull()
    expect(media.image?.poster?.width).toBeUndefined()
    expect(media.image?.poster?.height).toBeUndefined()
  })
})
