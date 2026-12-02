import { describe, expect, it } from 'bun:test'
import { resolveRenderableAsset } from './image/resolveRenderableAsset'

const image = {
  id: 'media-1',
  url: 'https://cdn.sanity.io/images/project/dataset/image-1-1200x800.jpg',
  focalX: 50,
  focalY: 50,
  alt: null,
  caption: null,
  credit: null,
  filename: null,
  filesize: null,
  mimeType: 'image/jpeg',
  title: null,
  poster: null,
}

describe('resolveRenderableAsset', () => {
  it('accepts normalized Sanity image assets', () => {
    expect(resolveRenderableAsset(image)).toEqual(image)
  })

  it('rejects files, including image-looking filenames, and malformed media', () => {
    expect(
      resolveRenderableAsset({
        ...image,
        url: 'https://cdn.sanity.io/files/project/dataset/photo.jpg',
      })
    ).toBeNull()
    expect(resolveRenderableAsset({ ...image, url: 'not a URL' })).toBeNull()
    expect(resolveRenderableAsset({ ...image, focalX: 101 })).toBeNull()
    expect(resolveRenderableAsset({ ...image, focalX: Number.NaN })).toBeNull()
    expect(resolveRenderableAsset({ ...image, mimeType: 'video/mp4' })).toBeNull()
    expect(resolveRenderableAsset({ ...image, mimeType: 'application/pdf' })).toBeNull()
    expect(resolveRenderableAsset({ ...image, width: 0 })).toBeNull()
    expect(resolveRenderableAsset({ ...image, width: Number.POSITIVE_INFINITY })).toBeNull()
    expect(resolveRenderableAsset(null)).toBeNull()
  })

  it('accepts SVG image assets without applying image transformations', () => {
    expect(
      resolveRenderableAsset({
        ...image,
        url: 'https://cdn.sanity.io/images/project/dataset/brand.svg',
      })
    ).not.toBeNull()
  })
})
