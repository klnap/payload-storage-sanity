import { expect, test } from 'bun:test'
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  Mp4OutputFormat,
  Output,
} from 'mediabunny'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { inspectMp4 } from '@/core/processing/isoMedia'

const options = {
  maxLongEdge: 1920,
  maxShortEdge: 1080,
  maxFrameRate: 60,
  bitrate: 10_000_000,
  removeAudio: false,
}

function runWorker(file: File, optimization = options, maxOutputBytes?: number) {
  const worker = new Worker(new URL('./videoCrop.worker.ts', import.meta.url))
  const result = new Promise<{
    type: string
    blob?: Blob
    key?: string
    size?: number
    width?: number
    height?: number
  }>((resolve, reject) => {
    worker.onerror = (error) => reject(new Error(error.message))
    worker.onmessage = ({ data }) => {
      if (data.type !== 'progress') resolve(data)
    }
    worker.postMessage({ id: 1, source: { type: 'file', file }, optimization, maxOutputBytes })
  })
  return result.finally(() => worker.terminate())
}

async function makeMp4(audio: 'none' | 'pcm') {
  const fixture = Bun.file(
    new URL('../../../tests/fixtures/generated-video-poster.mp4', import.meta.url)
  )
  const input = new Input({ source: new BlobSource(fixture), formats: ALL_FORMATS })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error('Missing fixture video track')
    const duration = await input.computeDuration()
    const packet = await new EncodedPacketSink(track).getFirstPacket()
    if (!packet) throw new Error('Missing fixture packet')
    const output = new Output({
      target: new BufferTarget(),
      format: new Mp4OutputFormat({ fastStart: false }),
    })
    const video = new EncodedVideoPacketSource('avc')
    output.addVideoTrack(video)
    const sound = audio === 'pcm' ? new EncodedAudioPacketSource('pcm-s16') : undefined
    if (sound) output.addAudioTrack(sound)
    await output.start()
    await Promise.all([
      video
        .add(packet, { decoderConfig: (await track.getDecoderConfig()) ?? undefined })
        .then(() => video.close()),
      sound
        ?.add(
          new EncodedPacket(new Uint8Array(2 * Math.ceil(48_000 * duration)), 'key', 0, duration),
          {
            decoderConfig: { codec: 'pcm-s16', numberOfChannels: 1, sampleRate: 48_000 },
          }
        )
        .then(() => sound.close()),
    ])
    await output.finalize()
    return new File([output.target.buffer ?? new ArrayBuffer(0)], 'fixture.mp4', {
      type: 'video/mp4',
    })
  } finally {
    input.dispose()
  }
}

test('remuxes a late-index ordinary MP4 without calling an encoder', async () => {
  const source = await makeMp4('none')
  expect((await inspectMp4(source))?.fastStart).toBe(false)
  const result = await runWorker(source)
  expect(result).toMatchObject({ type: 'complete', width: 32, height: 24 })
  if (!result.blob) throw new Error('Missing remuxed MP4')
  expect((await inspectMp4(result.blob))?.fastStart).toBe(true)
  expect((await runWorker(new File([result.blob], 'fast.mp4', { type: 'video/mp4' }))).type).toBe(
    'unchanged'
  )
})

test('removes actual audio by copying the H.264 video without an encoder', async () => {
  const source = await makeMp4('pcm')
  const inventory = await (await inspectMp4(source))?.readTracks()
  expect(inventory?.map(({ kind }) => kind)).toEqual(['vide', 'soun'])
  const result = await runWorker(source, { ...options, removeAudio: true })
  expect(result).toMatchObject({ type: 'complete', width: 32, height: 24 })
  if (!result.blob) throw new Error('Missing muted MP4')
  const output = new Input({ source: new BlobSource(result.blob), formats: ALL_FORMATS })
  try {
    expect(await output.getAudioTracks()).toHaveLength(0)
    expect(await (await output.getPrimaryVideoTrack())?.getCodec()).toBe('avc')
  } finally {
    output.dispose()
  }
})

test('does not silently remux audio removal when video resize needs an encoder', async () => {
  const result = await runWorker(await makeMp4('pcm'), {
    ...options,
    maxLongEdge: 24,
    maxShortEdge: 18,
    removeAudio: true,
  })
  // This runtime can remux but has no WebCodecs decoder for the necessary resize.
  expect(result).toMatchObject({ type: 'error', key: K.videoProcessingDecoder })
})

test('classifies a malformed recognized MP4 separately from an unsupported upload', async () => {
  const unsupported = new File(['RIFF\x08\x00\x00\x00AVI '], 'unsupported.avi', {
    type: 'video/x-msvideo',
  })
  const broken = new File(
    [Uint8Array.of(0, 0, 0, 12, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d)],
    'broken.mp4',
    {
      type: 'video/mp4',
    }
  )
  await expect(runWorker(unsupported)).resolves.toMatchObject({
    type: 'unchanged',
    size: unsupported.size,
  })
  await expect(runWorker(unsupported, options, 1)).resolves.toMatchObject({
    type: 'error',
    key: K.videoProcessingSize,
  })
  await expect(runWorker(unsupported, { ...options, removeAudio: true })).resolves.toMatchObject({
    type: 'error',
    key: K.videoSourceUnsupported,
  })
  await expect(runWorker(broken)).resolves.toMatchObject({
    type: 'error',
    key: K.videoSourceMalformed,
  })
})
