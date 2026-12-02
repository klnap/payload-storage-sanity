/** Read box headers by offset so large moov and mdat boxes never have to be buffered. */
export async function inspectMp4(
  source: Blob | { size: number; read: (start: number, end: number) => Promise<ArrayBuffer> }
) {
  const size = source.size
  const read =
    source instanceof Blob
      ? (start: number, end: number) => source.slice(start, end).arrayBuffer()
      : source.read

  async function boxAt(offset: number, end: number) {
    if (end - offset < 8) return
    const bytes = await read(offset, Math.min(end, offset + 16))
    if (bytes.byteLength < 8) return
    const view = new DataView(bytes)
    const type = String.fromCharCode(...new Uint8Array(bytes, 4, 4))
    const shortSize = view.getUint32(0)
    const header = shortSize === 1 ? 16 : 8
    if (bytes.byteLength < header) return
    const size = shortSize === 1 ? Number(view.getBigUint64(8)) : shortSize || end - offset
    if (!Number.isSafeInteger(size) || size < header || size > end - offset) return
    return { type, start: offset + header, end: offset + size }
  }

  let mediaBeforeMovie = false
  for (let offset = 0, count = 0; offset < size && count < 4096; count++) {
    const box = await boxAt(offset, size)
    if (!box) return
    if (box.type === 'mdat' || box.type === 'moof') mediaBeforeMovie = true
    if (box.type === 'moov') {
      let tracks = 0
      let movieHeader = false
      let fragmented = false
      let childOffset = box.start
      for (let count = 0; childOffset < box.end && count < 4096; count++) {
        const child = await boxAt(childOffset, box.end)
        if (!child) return
        if (child.type === 'trak') tracks++
        if (child.type === 'mvhd') movieHeader = true
        if (child.type === 'mvex') fragmented = true
        childOffset = child.end
      }
      if (!movieHeader || !tracks || childOffset !== box.end) return
      return { fastStart: !mediaBeforeMovie && !fragmented, tracks }
    }
    offset = box.end
  }
}
