import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type { NativeInput, NativeResult } from '@/core/processing/nativeContract'

let active = 0

export async function nativeRun<T>(
  input: NativeInput,
  maxBytes: number,
  optional: boolean,
  accept: (result: NativeResult) => Promise<T>,
  run: (
    source: string,
    output: string,
    signal: AbortSignal
  ) => Promise<Omit<NonNullable<NativeResult>, 'size' | 'body'> | null>
) {
  input.signal.throwIfAborted()
  if (input.size > maxBytes || active >= 2) {
    if (optional && input.size <= input.maxOutputBytes) return accept(null)
    throw new MediaError(K.videoCropSourceFileLimit)
  }
  active++
  let directory: string | undefined
  try {
    directory = await mkdtemp(join(tmpdir(), 'pss-native-'))
    const source = join(directory, 'source')
    const output = join(directory, 'result')
    const deadline = AbortSignal.timeout(90_000)
    const signal = AbortSignal.any([input.signal, deadline])
    let received = 0
    const digest = createHash('sha1')
    await pipeline(
      Readable.fromWeb(input.source as unknown as import('node:stream/web').ReadableStream),
      new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          digest.update(chunk)
          received += chunk.length
          callback(received > input.size ? new MediaError(K.videoCropSourceFileLimit) : null, chunk)
        },
      }),
      createWriteStream(source, { flags: 'wx', mode: 0o600 }),
      { signal }
    )
    const originalHash = digest.digest('hex')
    if (
      received === 0 ||
      (!input.deliveredSource &&
        (received !== input.size || (input.sourceHash && originalHash !== input.sourceHash)))
    )
      throw new MediaError(
        input.mimeType.startsWith('image/') ? K.imageSourceUnavailable : K.videoProcessingFailed
      )
    let result: NativeResult = null
    try {
      const metadata = await run(source, output, signal)
      signal.throwIfAborted()
      if (metadata) {
        const { size } = await stat(output)
        if (!size || size > Math.min(input.maxOutputBytes, maxBytes))
          throw new MediaError(K.videoProcessingSize)
        result = { ...metadata, originalHash, size, body: () => readNativeFile(output) }
      }
    } catch (error) {
      input.signal.throwIfAborted()
      if (
        !optional ||
        input.size > input.maxOutputBytes ||
        (error instanceof MediaError &&
          (error.key === K.videoSourceMalformed ||
            error.key === K.imageSourceMalformed ||
            error.key === K.imageCropMimeMismatch))
      )
        throw error
    }
    input.signal.throwIfAborted()
    return await accept(result)
  } finally {
    try {
      if (directory) await rm(directory, { force: true, recursive: true })
    } finally {
      active--
    }
  }
}

export function assertCrop(
  rect: { left: number; top: number; width: number; height: number },
  width: number,
  height: number
) {
  if (
    ![rect.left, rect.top, rect.width, rect.height].every(Number.isSafeInteger) ||
    rect.left < 0 ||
    rect.top < 0 ||
    rect.width < 1 ||
    rect.height < 1 ||
    rect.left + rect.width > width ||
    rect.top + rect.height > height
  )
    throw new MediaError(K.uploadInvalidCrop)
}

export function readNativeFile(path: string) {
  return Readable.toWeb(createReadStream(path)) as unknown as ReadableStream<Uint8Array>
}
