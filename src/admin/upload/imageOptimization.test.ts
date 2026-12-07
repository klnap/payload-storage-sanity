import { expect, test } from 'bun:test'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { ImagePreparationSkipped, inspectRasterMetadata } from '@/core/processing/rasterMetadata'
import { planImagePreparation, prepareImageFile, prepareImageForUpload } from './imageOptimization'
import { imageOutputDimensions } from './physicalImageCrop'

const pngSignature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)

function pngChunk(type: string, data: Uint8Array) {
  const byteString = new Uint8Array(12 + data.length)
  new DataView(byteString.buffer).setUint32(0, data.length)
  byteString.set(new TextEncoder().encode(type), 4)
  byteString.set(data, 8)
  return byteString
}

function png(width: number, height: number, ...chunks: Uint8Array<ArrayBuffer>[]) {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([8, 6], 8)
  return new File(
    [pngSignature, pngChunk('IHDR', header), ...chunks, pngChunk('IEND', new Uint8Array())],
    'source.png',
    { type: 'image/png' }
  )
}

function jpeg(width: number, height: number, ...metadata: Uint8Array[]) {
  const frame = new Uint8Array(19)
  frame.set([0xff, 0xc0, 0, 17, 8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3])
  frame.set([1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0], 10)
  return new File(
    [Uint8Array.of(0xff, 0xd8), ...metadata, frame, Uint8Array.of(0xff, 0xda, 0, 2, 0, 0xff, 0xd9)],
    'source.jpg',
    { type: 'image/jpeg' }
  )
}

function jpegSegment(marker: number, payload: Uint8Array) {
  const segment = new Uint8Array(payload.length + 4)
  segment.set([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff])
  segment.set(payload, 4)
  return segment
}

function webpChunk(type: string, payload: Uint8Array) {
  const chunk = new Uint8Array(8 + payload.length + (payload.length % 2))
  chunk.set(new TextEncoder().encode(type))
  new DataView(chunk.buffer).setUint32(4, payload.length, true)
  chunk.set(payload, 8)
  return chunk
}

function webp(...chunks: Uint8Array[]) {
  const body = new Uint8Array(12 + chunks.reduce((size, chunk) => size + chunk.length, 0))
  body.set(new TextEncoder().encode('RIFF'))
  new DataView(body.buffer).setUint32(4, body.length - 8, true)
  body.set(new TextEncoder().encode('WEBP'), 8)
  let offset = 12
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.length
  }
  return body
}

async function withWorkerResponse<T>(
  response: { skipped: string } | { error: string },
  run: () => Promise<T>
) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
  class FakeWorker {
    onmessage?: (event: MessageEvent) => void
    onerror?: () => void
    onmessageerror?: () => void
    terminate() {}
    postMessage() {
      queueMicrotask(() => this.onmessage?.({ data: response } as MessageEvent))
    }
  }
  Object.defineProperty(globalThis, 'Worker', {
    configurable: true,
    value: FakeWorker as unknown as typeof Worker,
  })
  try {
    return await run()
  } finally {
    if (original) Object.defineProperty(globalThis, 'Worker', original)
    else Reflect.deleteProperty(globalThis, 'Worker')
  }
}

test('fits either orientation and square images without upscaling', () => {
  for (const [width, height, outputWidth, outputHeight] of [
    [6000, 4000, 4096, 2731],
    [4000, 6000, 2731, 4096],
    [8000, 8000, 4096, 4096],
    [3840, 2160, 3840, 2160],
    [1920, 1080, 1920, 1080],
  ]) {
    expect(imageOutputDimensions(width, height, 4096)).toEqual({
      width: outputWidth,
      height: outputHeight,
    })
  }
})

test('starts a transformation only for crop or oversized eligible raster', async () => {
  expect(await planImagePreparation(png(3840, 2160), 4096)).toBeUndefined()
  expect(await planImagePreparation(png(8000, 8000), 4096)).toMatchObject({ width: 8000 })
  expect(
    await planImagePreparation(png(1920, 1080), 4096, {
      unit: '%',
      x: 0,
      y: 0,
      width: 50,
      height: 100,
    })
  ).toMatchObject({ width: 1920 })
  await expect(planImagePreparation(png(8100, 8000), 4096)).rejects.toThrow(ImagePreparationSkipped)
  await expect(
    planImagePreparation(png(8100, 8000), 4096, {
      unit: '%',
      x: 0,
      y: 0,
      width: 50,
      height: 100,
    })
  ).rejects.toThrow('64 megapixels')
  expect(await planImagePreparation(new File(['GIF89a'], 'source.gif'), 4096)).toBeUndefined()
  expect(
    await planImagePreparation(new File(['<svg/>'], 'source.svg', { type: 'image/svg+xml' }), 4096)
  ).toBeUndefined()
})

test('prepares an ordinary oversized JPEG and leaves an already-compliant JPEG unchanged', async () => {
  expect(await planImagePreparation(jpeg(6000, 4000), 4096)).toMatchObject({
    width: 6000,
    height: 4000,
  })
  expect(await planImagePreparation(jpeg(3840, 2160), 4096)).toBeUndefined()
})

test('classifies JPEG profiles and auxiliary metadata as safe automatic skips', async () => {
  const icc = jpegSegment(0xe2, new TextEncoder().encode('ICC_PROFILE\0'))
  const iptc = jpegSegment(0xed, new TextEncoder().encode('Photoshop 3.0\0'))
  for (const metadata of [icc, iptc]) {
    const source = jpeg(6000, 4000, metadata)
    const bytes = new Uint8Array(await source.arrayBuffer())
    expect(() => inspectRasterMetadata(bytes, source.type, false)).toThrow(ImagePreparationSkipped)
  }
})

test('classifies unsupported PNG and WebP metadata as safe automatic skips', async () => {
  const pngWithProfile = png(6000, 4000, pngChunk('iCCP', Uint8Array.of(1)))
  const pngBytes = new Uint8Array(await pngWithProfile.arrayBuffer())
  expect(() => inspectRasterMetadata(pngBytes, 'image/png', false)).toThrow(ImagePreparationSkipped)
  const webpWithExif = webp(webpChunk('EXIF', Uint8Array.of(1)))
  expect(() => inspectRasterMetadata(webpWithExif, 'image/webp', false)).toThrow(
    ImagePreparationSkipped
  )
})

test('does not classify a truncated JPEG with protected metadata as a safe skip', async () => {
  const source = jpeg(6000, 4000, jpegSegment(0xe2, new TextEncoder().encode('ICC_PROFILE\0')))
  const truncated = new Uint8Array(await source.slice(0, source.size - 1).arrayBuffer())
  expect(() => inspectRasterMetadata(truncated, source.type, false)).not.toThrow(
    ImagePreparationSkipped
  )
  expect(() => inspectRasterMetadata(truncated, source.type, false)).toThrow('invalid structure')
})

test('automatic preparation preserves original bytes when a valid JPEG cannot be safely transformed', async () => {
  const source = jpeg(6000, 4000, jpegSegment(0xe2, new TextEncoder().encode('ICC_PROFILE\0')))
  const original = new Uint8Array(await source.arrayBuffer())
  await withWorkerResponse({ skipped: 'JPEG profile cannot be preserved' }, async () => {
    expect(
      await prepareImageForUpload({
        source,
        maxLongEdge: 4096,
        maxOutputBytes: 10 * 1024 * 1024,
        signal: new AbortController().signal,
      })
    ).toMatchObject({ status: 'skipped' })
  })
  expect(new Uint8Array(await source.arrayBuffer())).toEqual(original)
})

test('uploads the original when browser image workers are unavailable', async () => {
  const source = jpeg(6000, 4000)
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: undefined })
  try {
    expect(
      await prepareImageForUpload({
        source,
        maxLongEdge: 4096,
        maxOutputBytes: 10 * 1024 * 1024,
        signal: new AbortController().signal,
      })
    ).toMatchObject({ status: 'skipped' })
  } finally {
    if (original) Object.defineProperty(globalThis, 'Worker', original)
    else Reflect.deleteProperty(globalThis, 'Worker')
  }
})

test('does not silently skip a user-requested physical crop', async () => {
  const source = jpeg(6000, 4000, jpegSegment(0xe2, new TextEncoder().encode('ICC_PROFILE\0')))
  await withWorkerResponse({ skipped: 'JPEG profile cannot be preserved' }, async () => {
    await expect(
      prepareImageFile({
        source,
        crop: { unit: '%', x: 0, y: 0, width: 50, height: 100 },
        maxLongEdge: 4096,
        maxOutputBytes: 10 * 1024 * 1024,
        signal: new AbortController().signal,
      })
    ).rejects.toThrow('JPEG profile cannot be preserved')
  })
})

test('does not use automatic fallback for corrupt or mismatched image bytes', async () => {
  const corrupt = new File(['not a JPEG'], 'broken.jpg', { type: 'image/jpeg' })
  await expect(
    prepareImageForUpload({
      source: corrupt,
      maxLongEdge: 4096,
      maxOutputBytes: 10 * 1024 * 1024,
      signal: new AbortController().signal,
    })
  ).rejects.toHaveProperty('key', K.imageCropUnsupportedFormat)

  const mismatched = new File([png(6000, 4000)], 'mismatch.jpg', { type: 'image/jpeg' })
  await expect(
    prepareImageForUpload({
      source: mismatched,
      maxLongEdge: 4096,
      maxOutputBytes: 10 * 1024 * 1024,
      signal: new AbortController().signal,
    })
  ).rejects.toThrow('does not match the selected file type')
})

test('rejects original-file fallback when it exceeds the effective upload limit', async () => {
  const source = jpeg(6000, 4000)
  await withWorkerResponse({ skipped: 'browser preparation unavailable' }, async () => {
    await expect(
      prepareImageForUpload({
        source,
        maxLongEdge: 4096,
        maxOutputBytes: 10,
        signal: new AbortController().signal,
      })
    ).rejects.toMatchObject({ key: expect.stringContaining('uploadMaxSizeExceeded') })
  })
})

test('preserves cancellation instead of falling back to the original', async () => {
  const controller = new AbortController()
  controller.abort()
  await expect(
    prepareImageForUpload({
      source: jpeg(6000, 4000),
      maxLongEdge: 4096,
      maxOutputBytes: 10 * 1024 * 1024,
      signal: controller.signal,
    })
  ).rejects.toMatchObject({ name: 'AbortError' })
})

test('preserves compliant PNG bytes with animation or color metadata and rejects unsafe re-encoding', async () => {
  for (const [chunk, reason] of [
    ['acTL', 'animated'],
    ['iCCP', 'color profile'],
  ]) {
    const metadata = pngChunk(chunk, Uint8Array.of(0))
    expect(await planImagePreparation(png(100, 100, metadata), 4096)).toBeUndefined()
    const source = png(8000, 8000, metadata)
    const sourceBytes = new Uint8Array(await source.arrayBuffer())
    expect(() => inspectRasterMetadata(sourceBytes, source.type, false)).toThrow(reason)
  }
})

test('accepts the APNG MIME type for originals within the edge limit', async () => {
  const within = new File([png(4000, 1000)], 'animated.apng', { type: 'image/apng' })
  const over = new File([png(5000, 1000)], 'animated.apng', { type: 'image/apng' })
  expect(await planImagePreparation(within, 4096)).toBeUndefined()
  await expect(planImagePreparation(over, 4096)).rejects.toThrow('Animated PNG')
})

test('restores dimension-independent PNG copyright metadata', async () => {
  const metadata = pngChunk('tEXt', new TextEncoder().encode('Copyright\0Example'))
  const source = png(8000, 8000, metadata)
  const plan = inspectRasterMetadata(new Uint8Array(await source.arrayBuffer()), source.type, false)
  const restored = await plan.restore(png(4096, 4096), { width: 4096, height: 4096 })
  expect(await restored.arrayBuffer()).toEqual(await png(4096, 4096, metadata).arrayBuffer())
})

test('normalizes JPEG Exif orientation without discarding copyright tags', async () => {
  const copyright = new TextEncoder().encode('Example copyright\0')
  const segment = new Uint8Array(60 + copyright.length)
  const view = new DataView(segment.buffer)
  segment.set([0xff, 0xe1, 0, 0, 69, 120, 105, 102, 0, 0])
  view.setUint16(2, segment.length - 2)
  view.setUint16(10, 0x4949)
  view.setUint16(12, 42, true)
  view.setUint32(14, 8, true)
  view.setUint16(18, 3, true)
  for (const [offset, tag, type, count, value] of [
    [20, 0x100, 4, 1, 6000],
    [32, 0x112, 3, 1, 6],
    [44, 0x8298, 2, copyright.length, 50],
  ]) {
    view.setUint16(offset, tag, true)
    view.setUint16(offset + 2, type, true)
    view.setUint32(offset + 4, count, true)
    view.setUint32(offset + 8, value, true)
  }
  segment.set(copyright, 60)
  const soi = Uint8Array.of(255, 216)
  const eoi = Uint8Array.of(255, 217)
  const blob = new Blob([soi, segment, eoi], { type: 'image/jpeg' })
  const plan = inspectRasterMetadata(new Uint8Array(await blob.arrayBuffer()), blob.type, false)
  expect(plan.orientation).toBe(6)
  const restored = await plan.restore(new Blob([soi, eoi], { type: blob.type }), {
    width: 2731,
    height: 4096,
  })
  const bytes = new Uint8Array(await restored.arrayBuffer())
  const output = new DataView(bytes.buffer)
  expect(output.getUint16(42, true)).toBe(1)
  expect(output.getUint32(30, true)).toBe(2731)
  expect(bytes.subarray(62, 62 + copyright.length)).toEqual(copyright)
})

test('keeps an image in a format outside the optimizer without claiming it was transformed', async () => {
  // One uncompressed 8-bit grayscale pixel with a complete TIFF directory.
  const entries = [
    [256, 3, 1],
    [257, 3, 1],
    [258, 3, 8],
    [259, 3, 1],
    [262, 3, 1],
    [273, 4, 122],
    [277, 3, 1],
    [278, 4, 1],
    [279, 4, 1],
  ]
  const bytes = new Uint8Array(123)
  const view = new DataView(bytes.buffer)
  bytes.set([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0])
  view.setUint16(8, entries.length, true)
  entries.forEach(([tag, type, value], index) => {
    const offset = 10 + index * 12
    view.setUint16(offset, tag, true)
    view.setUint16(offset + 2, type, true)
    view.setUint32(offset + 4, 1, true)
    view.setUint32(offset + 8, value, true)
  })
  bytes[122] = 128
  const source = new File([bytes], 'original.tif', { type: 'image/tiff' })
  const options = {
    source,
    maxLongEdge: 4096,
    maxOutputBytes: 1024,
    signal: new AbortController().signal,
  }
  expect((await prepareImageForUpload(options)).status).toBe('skipped')
  await expect(
    prepareImageFile({
      ...options,
      crop: { x: 0, y: 0, width: 10, height: 10 },
    })
  ).rejects.toHaveProperty('key', K.imageCropUnsupportedFormat)
})
