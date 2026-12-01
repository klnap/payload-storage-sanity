import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { hashVideoFile } from './preparePosterDraft'

test('hashes every byte of a video over 64 MiB using bounded chunks', async () => {
  const chunk = new Uint8Array(1024 * 1024).fill(127)
  const chunks = Array.from({ length: 65 }, () => chunk)
  class LargeVideo extends File {
    override arrayBuffer(): Promise<ArrayBuffer> {
      throw new Error('The entire file must not be read into memory')
    }
    override slice(start = 0, end = this.size, contentType?: string): Blob {
      expect(end - start).toBeLessThanOrEqual(chunk.byteLength)
      return super.slice(start, end, contentType)
    }
  }
  const file = new LargeVideo(chunks, 'long.mp4', { type: 'video/mp4' })
  const expected = createHash('sha1')
  for (const part of chunks) expected.update(part)
  expect(await hashVideoFile(file)).toBe(expected.digest('hex'))
  expect(hashVideoFile(file)).toBe(hashVideoFile(file))
})
