import { StreamTarget } from 'mediabunny'
import { formatBytesForMessage } from '@/core/config/uploadMaxSize'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'

const PAGE_BYTES = 2 * 1024 * 1024

/**
 * Collects muxer output in fixed pages. Writes past the limit stop the conversion early.
 * A regular Fast Start MP4 patches its reserved metadata and media header in place, so writes
 * can land at earlier positions.
 */
export function createOutputBuffer(maxOutputBytes: number) {
  const pages = new Map<number, Uint8Array<ArrayBuffer>>()
  let size = 0
  let tooLarge = false
  const target = new StreamTarget(
    new WritableStream({
      write({ data, position }) {
        size = Math.max(size, position + data.length)
        if (size > maxOutputBytes) {
          tooLarge = true
          throw new RangeError('Video processing output exceeds the size limit.')
        }
        for (let offset = 0; offset < data.length; ) {
          const index = Math.floor(position / PAGE_BYTES)
          const start = position % PAGE_BYTES
          const count = Math.min(data.length - offset, PAGE_BYTES - start)
          let page = pages.get(index)
          if (!page) {
            page = new Uint8Array(Math.min(PAGE_BYTES, maxOutputBytes - index * PAGE_BYTES))
            pages.set(index, page)
          }
          page.set(data.subarray(offset, offset + count), start)
          offset += count
          position += count
        }
      },
    })
  )
  return {
    target,
    get tooLarge() {
      return tooLarge
    },
    /** Call after the conversion ends, normally or at the size limit. */
    toBlob(): Blob {
      if (tooLarge || size > maxOutputBytes)
        throw new MediaError(K.videoProcessingSize, {
          size: formatBytesForMessage(maxOutputBytes),
        })
      const parts: Blob[] = []
      for (let offset = 0; offset < size; offset += PAGE_BYTES) {
        const index = offset / PAGE_BYTES
        const length = Math.min(PAGE_BYTES, size - offset)
        parts.push(new Blob([pages.get(index)?.subarray(0, length) ?? new Uint8Array(length)]))
        pages.delete(index)
      }
      return new Blob(parts, { type: 'video/mp4' })
    },
  }
}
