import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'

export function remoteVideoHeaders(url: string, size: number, fetchRange: typeof fetch = fetch) {
  let start = 0
  let cache = new Uint8Array(0)
  let requests = 0
  return {
    size,
    async read(offset: number, end: number) {
      if (offset === end) return new ArrayBuffer(0)
      if (offset < 0 || offset > end || end > size || end - offset > 16 * 1024) {
        throw new MediaError(K.videoProcessingInput)
      }
      if (offset >= start && end <= start + cache.byteLength) {
        return cache.slice(offset - start, end - start).buffer
      }
      if (++requests > 128) throw new MediaError(K.videoProcessingInput)
      const length = Math.min(16 * 1024, size - offset)
      const response = await fetchRange(url, {
        headers: { Range: `bytes=${offset}-${offset + length - 1}` },
        signal: AbortSignal.timeout(5000),
      }).catch(() => {
        throw new MediaError(K.videoDownloadFailed)
      })
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined)
        throw new MediaError(K.videoDownloadFailed)
      }
      const range = response.headers.get('Content-Range')
      if (
        response.status !== 206 ||
        !response.body ||
        (range && range !== `bytes ${offset}-${offset + length - 1}/${size}`)
      ) {
        await response.body?.cancel().catch(() => undefined)
        throw new MediaError(K.videoSourceRangeFailed)
      }
      const reader = response.body.getReader()
      const bytes = new Uint8Array(length)
      let count = 0
      try {
        while (count < length) {
          const { value, done } = await reader.read()
          if (done) break
          const part = value.subarray(0, length - count)
          bytes.set(part, count)
          count += part.byteLength
        }
      } catch {
        throw new MediaError(K.videoDownloadFailed)
      } finally {
        void reader.cancel().catch(() => undefined)
      }
      if (count < end - offset) throw new MediaError(K.videoSourceRangeFailed)
      start = offset
      cache = bytes.subarray(0, count)
      return cache.slice(0, end - offset).buffer
    },
  }
}
