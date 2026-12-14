/** Read box headers by offset so large moov and mdat boxes never have to be buffered. */
export type VideoHeaderSource =
  | Blob
  | { size: number; read: (start: number, end: number) => Promise<ArrayBuffer> }

export async function inspectMp4(source: VideoHeaderSource) {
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

  async function findChild(start: number, end: number, type: string) {
    for (let count = 0; start < end && count < 4096; count++) {
      const box = await boxAt(start, end)
      if (!box || box.type === type) return box
      start = box.end
    }
  }

  async function trackId(start: number, end: number) {
    const header = await findChild(start, end, 'tkhd')
    if (!header || header.end - header.start < 24) return
    const view = new DataView(await read(header.start, header.start + 24))
    if (view.byteLength !== 24) return
    const version = view.getUint8(0)
    if (version === 0 || version === 1) return view.getUint32(version === 0 ? 12 : 20)
  }

  async function readTrack(start: number, end: number) {
    const id = await trackId(start, end)
    const media = await findChild(start, end, 'mdia')
    const handler = media && (await findChild(media.start, media.end, 'hdlr'))
    if (!id || !media || !handler || handler.end - handler.start < 12) return
    const bytes = await read(handler.start + 8, handler.start + 12)
    if (bytes.byteLength !== 4) return
    let kind = String.fromCharCode(...new Uint8Array(bytes))
    if (kind === 'tmcd') {
      const mediaInfo = await findChild(media.start, media.end, 'minf')
      const table = mediaInfo && (await findChild(mediaInfo.start, mediaInfo.end, 'stbl'))
      const descriptions = table && (await findChild(table.start, table.end, 'stsd'))
      const sample = descriptions && (await boxAt(descriptions.start + 8, descriptions.end))
      if (sample?.type !== 'tmcd' || sample.end !== descriptions?.end) kind = 'other'
    }
    // QuickTime links its optional timecode track from the video track.
    const reference = await findChild(start, end, 'tref')
    const timecode = reference && (await findChild(reference.start, reference.end, 'tmcd'))
    const timecodeIds: number[] = []
    if (timecode) {
      const length = timecode.end - timecode.start
      if (length % 4 !== 0 || length > 1024) return
      const view = new DataView(await read(timecode.start, timecode.end))
      if (view.byteLength !== length) return
      for (let offset = 0; offset < length; offset += 4) timecodeIds.push(view.getUint32(offset))
    }
    return { id, kind, timecodeIds }
  }

  let mediaBeforeMovie = false
  for (let offset = 0, count = 0; offset < size && count < 4096; count++) {
    const box = await boxAt(offset, size)
    if (!box) return
    if (box.type === 'mdat' || box.type === 'moof') mediaBeforeMovie = true
    if (box.type === 'moov') {
      const tracks: { start: number; end: number }[] = []
      let movieHeader = false
      let fragmented = false
      let childOffset = box.start
      for (let count = 0; childOffset < box.end && count < 4096; count++) {
        const child = await boxAt(childOffset, box.end)
        if (!child) return
        if (child.type === 'trak') tracks.push(child)
        if (child.type === 'mvhd') movieHeader = true
        if (child.type === 'mvex') fragmented = true
        childOffset = child.end
      }
      if (!movieHeader || !tracks.length || childOffset !== box.end) return
      return {
        fastStart: !mediaBeforeMovie && !fragmented,
        tracks: tracks.length,
        async readTracks() {
          const inventory = []
          // The remote reader uses a bounded sequential range cache.
          for (const { start, end } of tracks) {
            const entry = await readTrack(start, end)
            if (!entry) return
            inventory.push(entry)
          }
          return inventory
        },
      }
    }
    offset = box.end
  }
}
