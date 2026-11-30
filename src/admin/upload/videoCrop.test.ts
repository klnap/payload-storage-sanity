import { describe, expect, test } from 'bun:test'
import { normalizeVideoCrop } from './videoCrop'

describe('video crop geometry', () => {
  test('aligns the origin and output dimensions for H.264 chroma constraints', () => {
    expect(normalizeVideoCrop({ left: 11.2, top: 7.5, width: 321, height: 181 }, 640, 360)).toEqual(
      {
        left: 10,
        top: 6,
        width: 322,
        height: 182,
      }
    )
  })

  test('rejects empty and out-of-bounds crop regions', () => {
    expect(() => normalizeVideoCrop({ left: 2, top: 2, width: 0, height: 10 }, 640, 360)).toThrow(
      'non-empty rectangle'
    )
    expect(() =>
      normalizeVideoCrop({ left: 620, top: 2, width: 30, height: 10 }, 640, 360)
    ).toThrow('non-empty rectangle')
  })

  test('rejects non-finite dimensions', () => {
    expect(() =>
      normalizeVideoCrop({ left: 0, top: 0, width: Number.NaN, height: 10 }, 640, 360)
    ).toThrow('finite positive pixel values')
  })

  test('rejects high-resolution sources before allocating a processing pipeline', () => {
    expect(() =>
      normalizeVideoCrop({ left: 0, top: 0, width: 100, height: 100 }, 7680, 4320)
    ).toThrow('up to approximately 4K resolution')
  })
})
