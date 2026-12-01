import { expect, test } from 'bun:test'
import { planImagePreparation } from './imageOptimization'
import { imageOutputDimensions } from './physicalImageCrop'
import { inspectRasterMetadata } from './rasterMetadata'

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
  await expect(planImagePreparation(png(8100, 8000), 4096)).rejects.toThrow('64 megapixels')
  expect(await planImagePreparation(new File(['GIF89a'], 'source.gif'), 4096)).toBeUndefined()
  expect(
    await planImagePreparation(new File(['<svg/>'], 'source.svg', { type: 'image/svg+xml' }), 4096)
  ).toBeUndefined()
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
