import { expect, mock, test } from 'bun:test'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'
import type { NativeInput } from '@/core/processing/nativeContract'
import { nativeRun } from './resources'

const input = (source = new Blob(['source'], { type: 'image/jpeg' })): NativeInput => ({
  source: source.stream(),
  size: source.size,
  mimeType: source.type,
  operation: { kind: 'optimize' },
  maxOutputBytes: 15 * 1024 * 1024,
  signal: new AbortController().signal,
})

test('a failed optional optimization can accept the original within the output limit', async () => {
  const failure = new MediaError(K.imageCropPreparationFailed)
  const accept = mock(async () => 'accepted')
  await expect(
    nativeRun(input(), 32 * 1024 * 1024, true, accept, async () => {
      throw failure
    })
  ).resolves.toBe('accepted')
  expect(accept).toHaveBeenCalledWith(null)
})

test('a source that requires no transformation can still be accepted unchanged', async () => {
  const accept = mock(async (result) => result)
  await expect(
    nativeRun(input(), 32 * 1024 * 1024, true, accept, async () => null)
  ).resolves.toBeNull()
  expect(accept).toHaveBeenCalledWith(null)
})

test('a source above the native image byte ceiling is rejected before processing', async () => {
  const source = new Blob([new Uint8Array(10)])
  const request = { ...input(source), size: 33 * 1024 * 1024 }
  const accept = mock(async () => 'accepted')
  const run = mock(async () => null)
  await expect(nativeRun(request, 32 * 1024 * 1024, true, accept, run)).rejects.toMatchObject({
    key: K.videoCropSourceFileLimit,
  })
  expect(run).not.toHaveBeenCalled()
  expect(accept).not.toHaveBeenCalled()
})
