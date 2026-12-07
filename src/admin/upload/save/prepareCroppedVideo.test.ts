import { expect, test } from 'bun:test'
import { prepareCroppedVideo } from './prepareCroppedVideo'

const file = new File(['processed'], 'clip.mp4', { type: 'video/mp4' })
const input = {
  processed: { file, width: 320, height: 240, duration: 1 },
  sourceWidth: 320,
  sourceHeight: 240,
  frame: { timestamp: 0.25 },
  point: { x: 25, y: 80 },
}

test('retains the validated video when the runtime cannot capture an optional poster', async () => {
  const signal = new AbortController().signal
  await expect(
    prepareCroppedVideo({ ...input, signal, posterPolicy: 'optional' })
  ).resolves.toMatchObject({
    file,
    poster: undefined,
    point: input.point,
  })
  await expect(
    prepareCroppedVideo({ ...input, signal, posterPolicy: 'required' })
  ).rejects.toThrow()
})

test('prepares just the cropped video when there is no poster to replace', async () => {
  const signal = new AbortController().signal
  await expect(
    prepareCroppedVideo({ ...input, signal, posterPolicy: 'disabled' })
  ).resolves.toMatchObject({ file, poster: undefined, previewPoster: undefined })
})

test('does not continue the upload on poster preparation cancellation', async () => {
  const controller = new AbortController()
  controller.abort()
  await expect(
    prepareCroppedVideo({
      ...input,
      signal: controller.signal,
      posterPolicy: 'optional',
    })
  ).rejects.toHaveProperty('name', 'AbortError')
})
