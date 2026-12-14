/** A valid raster cannot be transformed without losing information the editor must preserve. */
export class ImagePreparationSkipped extends Error {
  constructor(reason: string) {
    super(reason)
    this.name = 'ImagePreparationSkipped'
  }
}

function unsafe(reason: string): never {
  throw new Error(`Cannot safely prepare this image: ${reason}.`)
}

function text(bytes: Uint8Array, offset: number, length: number) {
  return String.fromCharCode(...bytes.subarray(offset, offset + length))
}

function validateJpeg(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let scanning = false
  for (let offset = 2; offset < bytes.length; ) {
    if (scanning) {
      offset = bytes.indexOf(0xff, offset)
      if (offset === -1) break
    }
    if (bytes[offset++] !== 0xff) break
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (scanning && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue
    scanning = false
    if (marker === 0xd9 && offset === bytes.length) return
    if (offset + 2 > bytes.length) break
    const length = view.getUint16(offset)
    const end = offset + length
    if (length < 2 || end > bytes.length) break
    if (marker === 0xda) scanning = true
    offset = end
  }
  return unsafe('the JPEG has invalid structure or auxiliary image data')
}

function* pngChunks(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let offset = 8; offset + 12 <= bytes.length; ) {
    const end = offset + 12 + view.getUint32(offset)
    if (end > bytes.length) break
    yield { type: text(bytes, offset + 4, 4), end }
    offset = end
  }
}

/** APNG declares its animation before the first image data chunk. */
export function isAnimatedPng(bytes: Uint8Array) {
  for (const { type } of pngChunks(bytes)) {
    if (type === 'acTL') return true
    if (type === 'IDAT' || type === 'IEND') break
  }
  return false
}

function validatePng(bytes: Uint8Array) {
  let animated = false
  let count = 0
  for (const { type, end } of pngChunks(bytes)) {
    if (++count > 4096) break
    if (type === 'acTL') animated = true
    if (type === 'IEND' && end === bytes.length) {
      if (animated) throw new ImagePreparationSkipped('Animated PNG cannot be resized safely.')
      return
    }
  }
  unsafe('the PNG has invalid structure or auxiliary data')
}

function validateWebp(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(4, true) + 8 !== bytes.length) unsafe('the WebP container size is invalid')
  let offset = 12
  let animated = false
  while (offset + 8 <= bytes.length) {
    const type = text(bytes, offset, 4)
    const size = view.getUint32(offset + 4, true)
    const end = offset + 8 + size + (size % 2)
    if (end > bytes.length) unsafe('the WebP container is truncated')
    if (type === 'VP8X' && size !== 10) unsafe('the WebP extended header is invalid')
    if (type === 'ANIM' || type === 'ANMF' || (type === 'VP8X' && bytes[offset + 8] & 2)) {
      animated = true
    }
    offset = end
  }
  if (offset !== bytes.length) unsafe('the WebP container is truncated')
  if (animated) throw new ImagePreparationSkipped('Animated WebP cannot be resized safely.')
}

/** Validate the container before decoding. Canvas cannot preserve animation. */
export function validateRasterSource(bytes: Uint8Array, mime: string) {
  if (mime === 'image/jpeg') return validateJpeg(bytes)
  if (mime === 'image/png') return validatePng(bytes)
  return validateWebp(bytes)
}
