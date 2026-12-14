import { describe, expect, test } from 'bun:test'
import { prepareImageFile } from './imageOptimization'
import {
  hasPhysicalImageCrop,
  remapFocalPointToCrop,
  renderRasterImage,
  resolvePhysicalImageCrop,
} from './physicalImageCrop'

describe('physical image crop geometry', () => {
  test('stops before decoding when image processing is cancelled', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(
      prepareImageFile({
        source: new File([], 'source.png', { type: 'image/png' }),
        crop: { unit: '%', x: 0, y: 0, width: 50, height: 50 },
        maxLongEdge: Infinity,
        maxOutputBytes: Infinity,
        signal: controller.signal,
      })
    ).rejects.toMatchObject({ name: 'AbortError' })
  })

  test('discards and closes a decoded image when cancellation arrives during decoding', async () => {
    const header = new Uint8Array(36)
    header.set([0x89, 0x50, 0x4e, 0x47], 0)
    new DataView(header.buffer).setUint32(16, 2)
    new DataView(header.buffer).setUint32(20, 2)
    new DataView(header.buffer).setUint32(8, 4)
    header.set([0x49, 0x45, 0x4e, 0x44], 28) // IEND, with zero length
    const original = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap')
    let resolveBitmap: ((bitmap: ImageBitmap) => void) | undefined
    let markDecodeStarted: (() => void) | undefined
    const decodeStarted = new Promise<void>((resolve) => {
      markDecodeStarted = resolve
    })
    let closed = false
    Object.defineProperty(globalThis, 'createImageBitmap', {
      configurable: true,
      value: () => {
        markDecodeStarted?.()
        return new Promise<ImageBitmap>((resolve) => {
          resolveBitmap = resolve
        })
      },
    })
    const controller = new AbortController()
    try {
      const result = renderRasterImage(
        new Blob([header], { type: 'image/png' }),
        'source.png',
        'image/png',
        {
          crop: { unit: '%', x: 0, y: 0, width: 50, height: 50 },
          signal: controller.signal,
          maxPixels: 50_000_000,
          quality: 1,
        }
      )
      await decodeStarted
      controller.abort()
      resolveBitmap?.({
        width: 2,
        height: 2,
        close: () => {
          closed = true
        },
      } as ImageBitmap)
      await expect(result).rejects.toMatchObject({ name: 'AbortError' })
      expect(closed).toBe(true)
    } finally {
      if (original) Object.defineProperty(globalThis, 'createImageBitmap', original)
      else Reflect.deleteProperty(globalThis, 'createImageBitmap')
    }
  })

  test('rejects MIME spoofing before invoking a browser decoder', async () => {
    const png = new Uint8Array(24)
    png.set([0x89, 0x50, 0x4e, 0x47], 0)
    await expect(
      prepareImageFile({
        source: new File([png], 'source.jpg', { type: 'image/jpeg' }),
        crop: { unit: '%', x: 0, y: 0, width: 50, height: 50 },
        maxLongEdge: Infinity,
        maxOutputBytes: Infinity,
        signal: new AbortController().signal,
      })
    ).rejects.toThrow('does not match the selected file type')
  })

  test('rejects decoded pixel bombs from image headers before decoding', async () => {
    const png = new Uint8Array(24)
    png.set([0x89, 0x50, 0x4e, 0x47], 0)
    const view = new DataView(png.buffer)
    view.setUint32(16, 100_000)
    view.setUint32(20, 100_000)
    await expect(
      prepareImageFile({
        source: new File([png], 'large.png', { type: 'image/png' }),
        crop: { unit: '%', x: 0, y: 0, width: 50, height: 50 },
        maxLongEdge: Infinity,
        maxOutputBytes: Infinity,
        signal: new AbortController().signal,
      })
    ).rejects.toThrow('64 megapixels')
  })

  test('resolves percent crops against decoded, orientation-adjusted dimensions', () => {
    expect(
      resolvePhysicalImageCrop({ unit: '%', x: 25, y: 10, width: 50, height: 60 }, 400, 200)
    ).toEqual({ left: 100, top: 20, width: 200, height: 120 })
  })

  test('resolves pixel crops without scaling', () => {
    expect(
      resolvePhysicalImageCrop({ unit: 'px', x: 10, y: 20, width: 90, height: 60 }, 400, 200)
    ).toEqual({
      left: 10,
      top: 20,
      width: 90,
      height: 60,
    })
  })

  test('rejects non-finite and out-of-bounds geometry', () => {
    expect(() =>
      resolvePhysicalImageCrop({ unit: '%', x: Number.NaN, y: 0, width: 50, height: 50 }, 400, 200)
    ).toThrow('finite number')
    expect(() =>
      resolvePhysicalImageCrop({ unit: '%', x: 75, y: 0, width: 50, height: 50 }, 400, 200)
    ).toThrow('inside the source image')
  })

  test('remaps the shared focal point and clamps it when outside the selected crop', () => {
    expect(
      remapFocalPointToCrop({ x: 50, y: 25 }, { unit: '%', x: 25, y: 0, width: 50, height: 50 })
    ).toEqual({
      x: 50,
      y: 50,
    })
    expect(
      remapFocalPointToCrop({ x: 10, y: 90 }, { unit: '%', x: 25, y: 25, width: 50, height: 50 })
    ).toEqual({
      x: 0,
      y: 100,
    })
    expect(
      remapFocalPointToCrop(
        { x: 50, y: 50 },
        { unit: 'px', x: 100, y: 50, width: 200, height: 100 },
        400,
        200
      )
    ).toEqual({ x: 50, y: 50 })
  })

  test('distinguishes the default full image from a physical crop', () => {
    expect(hasPhysicalImageCrop({ unit: '%', x: 0, y: 0, width: 100, height: 100 })).toBe(false)
    expect(hasPhysicalImageCrop({ unit: '%', x: 0, y: 0, width: 99, height: 100 })).toBe(true)
  })
})
