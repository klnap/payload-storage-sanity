type Dimensions = { width: number; height: number }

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

function cannotPreserve(reason: string): never {
  throw new ImagePreparationSkipped(`Cannot safely prepare this image: ${reason}.`)
}

function text(bytes: Uint8Array, offset: number, length: number) {
  return String.fromCharCode(...bytes.subarray(offset, offset + length))
}

function jpegMetadata(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const metadata: { marker: number; start: number; end: number }[] = []
  let skipReason: string | undefined
  let scanning = false
  for (let offset = 2; offset < bytes.length; ) {
    if (scanning) {
      offset = bytes.indexOf(0xff, offset)
      if (offset === -1) break
    }
    const start = offset
    if (bytes[offset++] !== 0xff) break
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (scanning && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue
    scanning = false
    if (marker === 0xd9 && offset === bytes.length) {
      if (skipReason) cannotPreserve(skipReason)
      return metadata
    }
    if (offset + 2 > bytes.length) break
    const length = view.getUint16(offset)
    const end = offset + length
    if (length < 2 || end > bytes.length) break
    if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
      if (metadata.length >= 128) skipReason ??= 'there are too many JPEG metadata segments'
      else metadata.push({ marker, start, end })
    }
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 8 || bytes[offset + 2] !== 8 || ![1, 3].includes(bytes[offset + 7])) {
        skipReason ??= 'the JPEG color encoding is unsupported'
      }
    } else if (marker === 0xda) {
      scanning = true
    } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4) {
      skipReason ??= 'the JPEG frame encoding is unsupported'
    }
    offset = end
  }
  return unsafe('the JPEG has invalid structure or auxiliary image data')
}

function prepareExif(segment: Uint8Array<ArrayBuffer>, cropped: boolean) {
  // APP1 Exif is a TIFF payload. Keep offsets and all untouched tag bytes intact.
  const view = new DataView(segment.buffer, segment.byteOffset + 10, segment.byteLength - 10)
  const little = view.byteLength >= 8 && view.getUint16(0) === 0x4949
  if (
    view.byteLength < 8 ||
    (!little && view.getUint16(0) !== 0x4d4d) ||
    view.getUint16(2, little) !== 42
  )
    unsafe('the JPEG Exif header is invalid')
  const patches: ((dimensions: Dimensions) => void)[] = []
  let orientation = 1
  let exif = 0
  function readIfd(offset: number, primary: boolean) {
    if (offset < 8 || offset + 2 > view.byteLength) unsafe('a JPEG Exif directory is invalid')
    const count = view.getUint16(offset, little)
    const next = offset + 2 + count * 12
    if (next + 4 > view.byteLength) unsafe('a JPEG Exif directory is truncated')
    const updatedTags = new Set<number>()
    for (let position = offset + 2; position < next; position += 12) {
      const tag = view.getUint16(position, little)
      const width = primary ? tag === 0x100 : tag === 0xa002
      const height = primary ? tag === 0x101 : tag === 0xa003
      const isOrientation = primary && tag === 0x112
      const isExif = primary && tag === 0x8769
      const isColorSpace = !primary && tag === 0xa001
      if (!width && !height && !isOrientation && !isExif && !isColorSpace) continue
      const type = view.getUint16(position + 2, little)
      if (
        updatedTags.has(tag) ||
        ![3, 4].includes(type) ||
        view.getUint32(position + 4, little) !== 1
      ) {
        unsafe('a JPEG Exif geometry or color tag is invalid')
      }
      updatedTags.add(tag)
      const read =
        type === 3 ? view.getUint16(position + 8, little) : view.getUint32(position + 8, little)
      if (isColorSpace && read !== 1) cannotPreserve('the JPEG Exif color space is unsupported')
      if (isExif) {
        if (type !== 4 || read === offset) unsafe('the nested JPEG Exif directory is invalid')
        exif = read
      }
      if (isOrientation) {
        if (read < 1 || read > 8) unsafe('the JPEG Exif orientation is invalid')
        orientation = read
      }
      if (width || height || isOrientation) {
        patches.push((dimensions) => {
          const value = width ? dimensions.width : height ? dimensions.height : 1
          if (type === 3) view.setUint16(position + 8, value, little)
          else view.setUint32(position + 8, value, little)
        })
      }
    }
    const thumbnail = view.getUint32(next, little)
    if (thumbnail && (!primary || cropped || orientation !== 1)) {
      cannotPreserve('the JPEG contains an embedded preview that cannot be updated')
    }
  }
  readIfd(view.getUint32(4, little), true)
  if (exif) readIfd(exif, false)
  return {
    orientation,
    update: (dimensions: Dimensions) => {
      for (const patch of patches) patch(dimensions)
    },
  }
}

function jpegPreparation(bytes: Uint8Array, cropped: boolean) {
  const segments = jpegMetadata(bytes)
  let exif: ReturnType<typeof prepareExif> | undefined
  let jfif: Uint8Array<ArrayBuffer> | undefined
  const preserved: Uint8Array<ArrayBuffer>[] = []
  for (const { marker, start, end } of segments) {
    const segment = new Uint8Array(bytes.subarray(start, end))
    const payload = end - start
    if (
      marker === 0xe0 &&
      !jfif &&
      payload === 18 &&
      text(segment, 4, 5) === 'JFIF\0' &&
      segment[16] === 0 &&
      segment[17] === 0
    ) {
      jfif = segment
      continue
    } else if (marker === 0xe1 && !exif && payload >= 18 && text(segment, 4, 6) === 'Exif\0\0') {
      exif = prepareExif(segment, cropped)
    } else if (marker !== 0xfe) {
      cannotPreserve(
        'the JPEG contains a color profile, auxiliary data or metadata the browser cannot preserve'
      )
    }
    preserved.push(segment)
  }
  return {
    orientation: exif?.orientation ?? 1,
    async restore(blob: Blob, dimensions: Dimensions) {
      if (!jfif && !preserved.length) return blob
      exif?.update(dimensions)
      const output = new Uint8Array(await blob.slice(0, 20).arrayBuffer())
      const hasJfif =
        output[2] === 0xff &&
        output[3] === 0xe0 &&
        output[4] === 0 &&
        output[5] === 16 &&
        text(output, 6, 5) === 'JFIF\0'
      const header = jfif ? [blob.slice(0, 2), jfif] : [blob.slice(0, hasJfif ? 20 : 2)]
      return new Blob([...header, ...preserved, blob.slice(hasJfif ? 20 : 2)], {
        type: blob.type,
      })
    },
  }
}

function* pngChunks(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 8
  for (let count = 0; count < 4096 && offset + 12 <= bytes.length; count++) {
    const end = offset + 12 + view.getUint32(offset)
    if (end > bytes.length) break
    const type = text(bytes, offset + 4, 4)
    yield { type, start: offset, data: offset + 8, end }
    if (type === 'IEND' && end === bytes.length) return
    offset = end
  }
  unsafe('the PNG has invalid structure or auxiliary data')
}

function pngPreparation(bytes: Uint8Array) {
  const chunks = [...pngChunks(bytes)]
  const preserved: { type: string; bytes: Uint8Array<ArrayBuffer> }[] = []
  let metadataSize = 0
  let skipReason: string | undefined
  if (bytes[24] > 8) skipReason = 'the PNG uses more than 8 bits per channel'
  const srgb = chunks.some(({ type }) => type === 'sRGB')
  for (const { type, start, data, end } of chunks) {
    if (['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS'].includes(type)) continue
    if (type === 'acTL') skipReason ??= 'the PNG is animated'
    if (
      type === 'gAMA' &&
      end - data === 8 &&
      (srgb || new DataView(bytes.buffer, bytes.byteOffset + data, 4).getUint32(0) === 45455)
    ) {
      // Standard sRGB transfer. Keep the explicit tag.
    } else if (type === 'cHRM' && end - data === 36 && srgb) {
      // The sRGB chunk takes precedence over cHRM.
    } else if (type === 'sRGB' && end - data === 5 && bytes[data] <= 3) {
      // Explicit sRGB rendering intent.
    } else if (type === 'pHYs' && end - data === 13) {
      // Pixel density is independent of the number of pixels.
    } else if (
      type === 'tEXt' &&
      /^(Copyright|Author|Title|Description|Software|Creation Time)\0/.test(
        text(bytes, data, Math.min(20, end - 4 - data))
      )
    ) {
      // These standard text tags describe the image independently of its dimensions.
    } else {
      skipReason ??= 'the PNG contains a color profile or metadata the browser cannot preserve'
    }
    metadataSize += end - start
    if (metadataSize > 2 * 1024 * 1024) skipReason ??= 'the PNG metadata exceeds the browser limit'
    if (!skipReason) preserved.push({ type, bytes: new Uint8Array(bytes.subarray(start, end)) })
  }
  if (skipReason) cannotPreserve(skipReason)
  return {
    orientation: 1,
    async restore(blob: Blob) {
      if (!preserved.length) return blob
      const encoded = [...pngChunks(new Uint8Array(await blob.arrayBuffer()))]
      const [header, ...rest] = encoded
      if (header?.type !== 'IHDR') unsafe('the encoder did not produce a valid PNG header')
      const replaced = new Set(preserved.map(({ type }) => type))
      if (replaced.has('sRGB') || replaced.has('gAMA')) replaced.add('iCCP')
      return new Blob(
        [
          blob.slice(0, header.end),
          ...preserved.map(({ bytes }) => bytes),
          ...rest
            .filter(({ type }) => !replaced.has(type))
            .map(({ start, end }) => blob.slice(start, end)),
        ],
        { type: blob.type }
      )
    },
  }
}

function webpPreparation(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(4, true) + 8 !== bytes.length) unsafe('the WebP container size is invalid')
  let offset = 12
  let skipReason: string | undefined
  while (offset + 8 <= bytes.length) {
    const type = text(bytes, offset, 4)
    const size = view.getUint32(offset + 4, true)
    const end = offset + 8 + size + (size % 2)
    if (end > bytes.length) unsafe('the WebP container is truncated')
    if (type === 'ANIM' || type === 'ANMF') skipReason ??= 'the WebP is animated'
    if (!['VP8X', 'VP8 ', 'VP8L', 'ALPH'].includes(type)) {
      skipReason ??= 'the WebP contains a color profile or metadata the browser cannot preserve'
    }
    if (type === 'VP8X' && (size !== 10 || (bytes[offset + 8] & ~0x10) !== 0)) {
      skipReason ??= 'the WebP contains animation or unsupported metadata'
    }
    offset = end
  }
  if (offset !== bytes.length) unsafe('the WebP container is truncated')
  if (skipReason) cannotPreserve(skipReason)
  return { orientation: 1, restore: (blob: Blob) => blob }
}

export function inspectRasterMetadata(bytes: Uint8Array, mime: string, cropped: boolean) {
  if (mime === 'image/jpeg') return jpegPreparation(bytes, cropped)
  if (mime === 'image/png') return pngPreparation(bytes)
  return webpPreparation(bytes)
}
