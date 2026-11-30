import { describe, expect, test } from 'bun:test'

import { imageDimensionsFromMedia, isAssetAvailable } from '@/assets/delivery'

describe('isAssetAvailable', () => {
  test('returns false for deleted sync status', () => {
    expect(
      isAssetAvailable({
        id: 1,
        url: 'https://cdn.example.com/a.jpg',
        sync: { status: 'deleted' },
      })
    ).toBe(false)
  })

  test('returns false when asset id exists without upstream locators', () => {
    expect(
      isAssetAvailable({
        id: 1,
        sanity: { asset: { _id: 'image-abc' } },
        url: null,
        sync: { status: 'available' },
      })
    ).toBe(false)
  })

  test('returns true when path is present and status is available', () => {
    expect(
      isAssetAvailable({
        id: 1,
        sanity: { asset: { path: 'images/demo/a.jpg' } },
        sync: { status: 'available' },
      })
    ).toBe(true)
  })
})

describe('imageDimensionsFromMedia', () => {
  test('extracts dimensions from sanity.asset.metadata only', () => {
    expect(
      imageDimensionsFromMedia({
        id: 1,
        sanity: {
          asset: {
            metadata: { dimensions: { width: 800, height: 600, aspectRatio: 1.33 } },
          },
        },
      })
    ).toEqual({ width: 800, height: 600, aspectRatio: 1.33 })

    expect(
      imageDimensionsFromMedia({
        id: 2,
        width: 1000,
        height: 500,
      })
    ).toBeNull()
  })
})
