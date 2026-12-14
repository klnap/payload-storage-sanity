import type { VideoHeaderSource } from '@/core/processing/isoMedia'

// Mediabunny decodes the AV tracks. This reads only the EBML track inventory
// to detect other tracks that its demuxer does not expose.
export async function inspectMatroskaTracks(source: VideoHeaderSource) {
  const size = source.size
  const read =
    source instanceof Blob
      ? (start: number, end: number) => source.slice(start, end).arrayBuffer()
      : source.read

  async function elementAt(offset: number, limit: number) {
    const bytes = new Uint8Array(await read(offset, Math.min(offset + 12, limit)))
    const id = readVint(bytes, 0, 'id')
    if (!id) return
    const length = readVint(bytes, id.width, 'size')
    if (!length) return
    const start = offset + id.width + length.width
    const end = length.unknown ? limit : start + length.value
    if (!Number.isSafeInteger(end) || end > limit || start > end) return
    return { id: id.value, start, end, unknown: length.unknown }
  }

  async function find(start: number, end: number, id: number) {
    for (let count = 0; start < end && count < 4096; count++) {
      const element = await elementAt(start, end)
      if (!element || element.id === id) return element
      if (element.unknown) return
      start = element.end
    }
  }

  async function uint(start: number, end: number) {
    if (end - start < 1 || end - start > 6) return
    const bytes = new Uint8Array(await read(start, end))
    if (bytes.length !== end - start) return
    return bytes.reduce((value, byte) => value * 256 + byte, 0)
  }

  const header = await elementAt(0, size)
  if (header?.id !== 0x1a45dfa3 || header.unknown) return
  const segment = await find(header.end, size, 0x18538067)
  // Concatenated segments can carry an independent inventory.
  if (!segment || segment.end !== size) return
  const tracks = await find(segment.start, segment.end, 0x1654ae6b)
  if (!tracks || tracks.unknown) return
  const inventory = []
  let offset = tracks.start
  for (let count = 0; offset < tracks.end && count < 4096; count++) {
    const entry = await elementAt(offset, tracks.end)
    if (!entry || entry.unknown) return
    offset = entry.end
    if (entry.id !== 0xae) continue
    const number = await find(entry.start, entry.end, 0xd7)
    const type = await find(entry.start, entry.end, 0x83)
    if (!number || !type || number.unknown || type.unknown) return
    const id = await uint(number.start, number.end)
    const trackType = await uint(type.start, type.end)
    if (!id || !trackType) return
    inventory.push({
      id,
      kind: trackType === 1 ? 'vide' : trackType === 2 ? 'soun' : 'other',
      timecodeIds: [],
    })
  }
  if (offset === tracks.end && inventory.length) return inventory
}

function readVint(bytes: Uint8Array, offset: number, type: 'id' | 'size') {
  const first = bytes[offset]
  if (!first) return
  const width = Math.clz32(first) - 23
  if (width > (type === 'id' ? 4 : 8) || offset + width > bytes.length) return
  const marker = 0x100 >> width
  let value = type === 'id' ? first : first & (marker - 1)
  let unknown = type === 'size' && value === marker - 1
  for (let i = 1; i < width; i++) {
    const byte = bytes[offset + i]
    value = value * 256 + byte
    unknown &&= byte === 0xff
  }
  if (!unknown && !Number.isSafeInteger(value)) return
  return { value, width, unknown }
}
