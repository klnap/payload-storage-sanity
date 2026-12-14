import { describe, expect, test } from 'bun:test'
import { MediaError } from '@/core/processing/error'
import type { SanityAsset } from '@/sanity/assets'
import { sourcePath } from './source'

const sha = 'a'.repeat(40)
const image = {
  _id: `image-${sha}-100x50-jpg`,
  _type: 'sanity.imageAsset',
  path: `images/demo/production/${sha}-100x50.jpg`,
  sha1hash: sha,
} as unknown as SanityAsset
const file = {
  _id: `file-${sha}-mp4`,
  _type: 'sanity.fileAsset',
  path: `files/demo/production/${sha}.mp4`,
  sha1hash: sha,
} as unknown as SanityAsset

describe('sourcePath', () => {
  test('derives the CDN URL for images and files', () => {
    expect(sourcePath(image, 'demo', 'production')).toBe(
      `https://cdn.sanity.io/images/demo/production/${sha}-100x50.jpg`
    )
    expect(sourcePath(file, 'demo', 'production')).toBe(
      `https://cdn.sanity.io/files/demo/production/${sha}.mp4`
    )
  })

  test('rejects an asset whose stored path, type or hash disagrees with its id', () => {
    expect(() =>
      sourcePath({ ...image, path: `images/demo/production/${sha}-1x1.jpg` }, 'demo', 'production')
    ).toThrow(MediaError)
    expect(() => sourcePath({ ...image, _type: 'sanity.fileAsset' }, 'demo', 'production')).toThrow(
      MediaError
    )
    expect(() => sourcePath({ ...file, sha1hash: 'b'.repeat(40) }, 'demo', 'production')).toThrow(
      MediaError
    )
  })

  test('rejects an unsafe project or dataset segment', () => {
    expect(() => sourcePath(image, 'demo/../x', 'production')).toThrow(MediaError)
    expect(() => sourcePath(image, 'demo', 'prod uction')).toThrow(MediaError)
  })
})
