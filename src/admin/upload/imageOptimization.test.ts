import { expect, test } from 'bun:test'
import { IMAGE_OPTIMIZATION_DEFAULTS } from '@/core/config/assetOptimization'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { imageOutputDimensions } from '@/core/processing/imageGeometry'
import { ImagePreparationSkipped, validateRasterSource } from '@/core/processing/rasterValidation'
import {
  type ImageWorkerRequest,
  planImagePreparation,
  prepareImageFile,
  prepareImageForUpload,
} from './imageOptimization'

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
  run: () => Promise<T>,
  request?: (message: ImageWorkerRequest) => void
) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
  class FakeWorker {
    onmessage?: (event: MessageEvent) => void
    onerror?: () => void
    onmessageerror?: () => void
    terminate() {}
    postMessage(message: ImageWorkerRequest) {
      request?.(message)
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
  expect(imageOutputDimensions(5911, 3941, 2560)).toEqual({ width: 2560, height: 1707 })
  for (const [width, height, outputWidth, outputHeight] of [
    [6000, 4000, 4096, 2731],
    [12000, 1, 4096, 1],
    [1, 12000, 1, 4096],
    [4096, 1000, 4096, 1000],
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

test.each([
  [8064, 6048, 3840, 2880],
  [6048, 8064, 2880, 3840],
  [6000, 4000, 3840, 2560],
  [4000, 6000, 2560, 3840],
  [7680, 4320, 3840, 2160],
  [5911, 3941, 3840, 2560],
  [6000, 6000, 3840, 3840],
  [8000, 2000, 3840, 960],
  [2000, 8000, 960, 3840],
  [3840, 2160, 3840, 2160],
  [3200, 2400, 3200, 2400],
  [1920, 1080, 1920, 1080],
])('fits %i × %i within the default edge', (width, height, expectedWidth, expectedHeight) => {
  expect(imageOutputDimensions(width, height, IMAGE_OPTIMIZATION_DEFAULTS.maxLongEdge)).toEqual({
    width: expectedWidth,
    height: expectedHeight,
  })
})

test.each([
  [undefined, 0.92],
  [84, 0.84],
] as const)('maps a quality of %s to Canvas quality %s', async (quality, expected) => {
  const source = jpeg(8064, 6048)
  const messages: ImageWorkerRequest[] = []
  const result = await withWorkerResponse(
    { skipped: 'Fixture only inspects the worker request' },
    () =>
      prepareImageForUpload({
        source,
        quality,
        maxLongEdge: IMAGE_OPTIMIZATION_DEFAULTS.maxLongEdge,
        maxOutputBytes: source.size,
        signal: new AbortController().signal,
      }),
    (message) => messages.push(message)
  )
  expect(result.status).toBe('skipped')
  expect(messages).toHaveLength(1)
  expect(messages[0]).toMatchObject({
    quality: expected,
    maxLongEdge: 3840,
    header: { width: 8064, height: 6048 },
  })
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

test('ICC, EXIF, XMP and IPTC do not prevent planning or source validation', async () => {
  const segments = [
    jpegSegment(0xe2, new TextEncoder().encode('ICC_PROFILE\0')),
    jpegSegment(0xe1, new TextEncoder().encode('Exif\0\0')),
    jpegSegment(0xe1, new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0')),
    jpegSegment(0xed, new TextEncoder().encode('Photoshop 3.0\0')),
  ]
  for (const metadata of [[], ...segments.map((segment) => [segment]), segments]) {
    const source = jpeg(5911, 3941, ...metadata)
    expect(await planImagePreparation(source, 2560)).toEqual({
      mimeType: 'image/jpeg',
      width: 5911,
      height: 3941,
    })
    const bytes = new Uint8Array(await source.arrayBuffer())
    expect(() => validateRasterSource(bytes, source.type)).not.toThrow()
  }
})

test('finds a JPEG frame beyond the header prefix when many APP segments precede it', async () => {
  const app = jpegSegment(0xe2, new Uint8Array(64_000))
  const source = jpeg(5911, 3941, ...Array.from({ length: 34 }, () => app))
  expect(await planImagePreparation(source, 2560)).toEqual({
    mimeType: 'image/jpeg',
    width: 5911,
    height: 3941,
  })
})

test('does not drop PNG or WebP animation when preparing media', async () => {
  const apng = png(3000, 1000, pngChunk('acTL', new Uint8Array(8)))
  expect(() =>
    validateRasterSource(webp(webpChunk('ANIM', new Uint8Array(6))), 'image/webp')
  ).toThrow(ImagePreparationSkipped)
  const bytes = new Uint8Array(await apng.arrayBuffer())
  expect(() => validateRasterSource(bytes, 'image/png')).toThrow(ImagePreparationSkipped)
  for (const [mime, raster] of [
    ['image/png', png(3000, 1000, pngChunk('iCCP', Uint8Array.of(1)))],
    ['image/webp', new Blob([webp(webpChunk('ICCP', Uint8Array.of(1)))])],
  ] as const) {
    const profiled = new Uint8Array(await raster.arrayBuffer())
    expect(() => validateRasterSource(profiled, mime)).not.toThrow()
  }
})

test('an optional encoder failure keeps the original only within the upload limit', async () => {
  const source = jpeg(5911, 3941)
  await withWorkerResponse({ skipped: 'Encoder unavailable' }, async () => {
    const options = { source, maxLongEdge: 2560, signal: new AbortController().signal }
    await expect(
      prepareImageForUpload({ ...options, maxOutputBytes: source.size })
    ).resolves.toEqual({
      status: 'skipped',
      reason: 'Encoder unavailable',
    })
    await expect(prepareImageForUpload({ ...options, maxOutputBytes: 1 })).rejects.toMatchObject({
      key: K.uploadMaxSizeExceeded,
    })
    await expect(
      prepareImageFile({
        ...options,
        maxOutputBytes: source.size,
        crop: { x: 0, y: 0, width: 50, height: 50 },
      })
    ).rejects.toThrow('Encoder unavailable')
  })
})

test('a malformed source cannot use the optional encoder fallback', async () => {
  const source = jpeg(5911, 3941)
  const truncated = new Uint8Array(await source.slice(0, -2).arrayBuffer())
  expect(() => validateRasterSource(truncated, source.type)).toThrow('invalid structure')
  await withWorkerResponse({ error: 'Could not decode source' }, async () => {
    await expect(
      prepareImageForUpload({
        source,
        maxLongEdge: 2560,
        maxOutputBytes: source.size,
        signal: new AbortController().signal,
      })
    ).rejects.toThrow('Could not decode source')
  })
})
