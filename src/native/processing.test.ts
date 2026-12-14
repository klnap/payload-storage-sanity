import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import {
  IMAGE_OPTIMIZATION_DEFAULTS,
  resolveAssetOptimization,
} from '@/core/config/assetOptimization'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import type { NativeInput, NativeResult } from '@/core/processing/nativeContract'
import { execute, isolatedInput } from './ffmpeg'
import { nativeImage } from './image'
import { nativeVideo } from './video'

const policies = resolveAssetOptimization(undefined)
const noAbort = () => new AbortController().signal
const deadline = () => AbortSignal.timeout(15_000)

test('native media inputs can read only a forced, whitelisted inherited descriptor', () => {
  for (const format of ['mov', 'matroska', 'mjpeg'] as const) {
    const args = isolatedInput(format)
    expect(args).toContain('-protocol_whitelist')
    expect(args[args.indexOf('-protocol_whitelist') + 1]).toBe('fd')
    expect(args).toContain('-format_whitelist')
    expect(args[args.indexOf('-format_whitelist') + 1]).toBe(format)
    expect(args.slice(-4)).toEqual(['-fd', '3', '-i', 'fd:'])
    expect(args).not.toContain('file')
    expect(args).not.toContain('http')
    expect(args).not.toContain('https')
  }
  const mov = isolatedInput('mov')
  expect(mov[mov.indexOf('-enable_drefs') + 1]).toBe('0')
  expect(mov[mov.indexOf('-use_absolute_path') + 1]).toBe('0')
})

function input(blob: Blob, operation: NativeInput['operation']): NativeInput {
  return {
    source: blob.stream(),
    size: blob.size,
    mimeType: blob.type,
    operation,
    maxOutputBytes: 16_000_000,
    signal: noAbort(),
  }
}

async function bytes(result: NativeResult) {
  if (!result) throw new Error('Expected a prepared result')
  return Buffer.from(await new Response(result.body()).arrayBuffer())
}

async function raster(format: 'jpeg' | 'png' | 'webp', orientation?: number) {
  const width = 64
  const height = 32
  const raw = Buffer.alloc(width * height * 4)
  for (let index = 0; index < width * height; index++) {
    const left = index % width < width / 2
    raw.set(left ? [255, 0, 0, 128] : [0, 255, 0, 255], index * 4)
  }
  const encoder = sharp(raw, { raw: { width, height, channels: 4 } })
  const bytes = new Uint8Array(await encoder.toFormat(format).toBuffer())
  const mimeType = `image/${format}`
  if (!orientation) return new Blob([bytes], { type: mimeType })
  // A minimal TIFF IFD carrying a single orientation tag.
  const exif = Uint8Array.of(
    255,
    225,
    0,
    34,
    69,
    120,
    105,
    102,
    0,
    0,
    73,
    73,
    42,
    0,
    8,
    0,
    0,
    0,
    1,
    0,
    18,
    1,
    3,
    0,
    1,
    0,
    0,
    0,
    orientation,
    0,
    0,
    0,
    0,
    0,
    0,
    0
  )
  return new Blob([bytes.subarray(0, 2), exif, bytes.subarray(2)], { type: mimeType })
}

describe('native Sharp image processing', () => {
  test('uses the plugin Sharp engine and preserves dimensions, alpha and selected pixels', async () => {
    await nativeImage.verify()
    const source = await raster('png')
    const result = await nativeImage.run(
      input(source, {
        kind: 'crop',
        rect: { left: 0, top: 0, width: 30, height: 20 },
      }),
      false,
      bytes
    )
    const { data, info } = await sharp(result).raw().toBuffer({ resolveWithObject: true })
    expect(info).toMatchObject({ width: 30, height: 20, channels: 4 })
    expect([...data.subarray(0, 4)]).toEqual([255, 0, 0, 128])
    expect([...data.subarray(-4)]).toEqual([255, 0, 0, 128])
  })

  test('crops an image whose CDN rendition differs from the stored original in size and SHA-1', async () => {
    const delivered = await raster('jpeg')
    const stored = {
      size: delivered.size + 23,
      sha1hash: createHash('sha1').update('stored').digest('hex'),
    }
    const rect = { left: 0, top: 0, width: 30, height: 20 }
    const strict = {
      ...input(delivered, { kind: 'crop', rect }),
      size: stored.size,
      sourceHash: stored.sha1hash,
    }
    await expect(nativeImage.run(strict, false, bytes)).rejects.toMatchObject({
      key: K.imageSourceUnavailable,
    })
    const result = await nativeImage.run(
      { ...strict, source: delivered.stream(), sourceHash: undefined, deliveredSource: true },
      false,
      bytes
    )
    const { data, info } = await sharp(result).raw().toBuffer({ resolveWithObject: true })
    expect(info).toMatchObject({ width: 30, height: 20 })
    // The left half is red (flattened onto black by JPEG); the right half would be green.
    const [red, green, blue] = data.subarray(0, 3)
    expect(red).toBeGreaterThan(100)
    expect(green).toBeLessThan(40)
    expect(blue).toBeLessThan(40)
    const oversized = {
      ...strict,
      source: delivered.stream(),
      size: delivered.size - 1,
      deliveredSource: true,
    }
    await expect(nativeImage.run(oversized, false, bytes)).rejects.toThrow()
  })

  test('retains a compliant original and resizes JPEG and WebP when requested', async () => {
    for (const format of ['jpeg', 'webp'] as const) {
      const source = await raster(format)
      expect(
        await nativeImage.run(input(source, { kind: 'optimize' }), policies.image, async (r) => r)
      ).toBeNull()
      const output = await nativeImage.run(
        input(source, { kind: 'optimize' }),
        { ...IMAGE_OPTIMIZATION_DEFAULTS, maxLongEdge: 32 },
        bytes
      )
      expect(await sharp(output).metadata()).toMatchObject({ format, width: 32, height: 16 })
    }
  })

  test('applies EXIF orientation before cropping and validates the output orientation', async () => {
    const source = await raster('jpeg', 6)
    const output = await nativeImage.run(
      input(source, {
        kind: 'crop',
        rect: { left: 0, top: 0, width: 24, height: 20 },
      }),
      false,
      bytes
    )
    const metadata = await sharp(output).metadata()
    expect(metadata).toMatchObject({ width: 24, height: 20 })
    expect(metadata.orientation).toBeUndefined()
    const pixel = await sharp(output)
      .extract({ left: 8, top: 8, width: 1, height: 1 })
      .raw()
      .toBuffer()
    expect(pixel[0]).toBeGreaterThan(pixel[1]! + 50)
  })

  test.each([
    [2, 16, 8, 15, 0], // horizontal mirror puts the original red left half on the right
    [6, 8, 16, 0, 0], // clockwise rotation puts the red left half at the top
    [7, 8, 16, 0, 15], // transverse mirror puts the red left half at the bottom
  ])(
    'normalizes EXIF orientation %i into the output pixels',
    async (orientation, width, height, x, y) => {
      const source = await raster('jpeg', orientation)
      const output = await nativeImage.run(
        input(source, { kind: 'optimize' }),
        { ...IMAGE_OPTIMIZATION_DEFAULTS, maxLongEdge: 16 },
        bytes
      )
      const { data, info } = await sharp(output).raw().toBuffer({ resolveWithObject: true })
      expect(info).toMatchObject({ width, height })
      const offset = (y * width + x) * info.channels
      expect(data[offset]).toBeGreaterThan(data[offset + 1]! + 50)
      expect((await sharp(output).metadata()).orientation).toBeUndefined()
    }
  )

  test('reduces a 5911 × 3941 profiled JPEG to 3840 × 2560 without retaining metadata', async () => {
    const tagged = await sharp({
      create: { width: 5911, height: 3941, channels: 3, background: '#ca4820' },
    })
      .withIccProfile('p3')
      .withExif({ IFD0: { Artist: 'test' } })
      .jpeg()
      .toBuffer()
    expect(await sharp(tagged).metadata()).toMatchObject({
      hasProfile: true,
      exif: expect.any(Buffer),
    })
    const source = new Blob([new Uint8Array(tagged)], { type: 'image/jpeg' })
    const output = await nativeImage.run(input(source, { kind: 'optimize' }), policies.image, bytes)
    const { data, info } = await sharp(output).raw().toBuffer({ resolveWithObject: true })
    expect(info).toMatchObject({ width: 3840, height: 2560, channels: 3 })
    expect(await sharp(output).metadata()).toMatchObject({ format: 'jpeg', hasProfile: false })
    expect((await sharp(output).metadata()).exif).toBeUndefined()
    expect(data[0]).toBeGreaterThan(data[1]! + 80)
    await expect(
      nativeImage.run(
        input(source.slice(0, 25, source.type), { kind: 'optimize' }),
        policies.image,
        bytes
      )
    ).rejects.toMatchObject({ key: K.imageSourceMalformed })
  })

  test.each([
    ['png', 511, 511, 256, 256],
    ['webp', 19, 513, 9, 256],
    ['jpeg', 517, 1, 256, 1],
  ] as const)(
    'resizes opaque %s with independently expected geometry',
    async (format, width, height, expectedWidth, expectedHeight) => {
      const source = await sharp({ create: { width, height, channels: 3, background: '#123456' } })
        .toFormat(format)
        .toBuffer()
      const blob = new Blob([new Uint8Array(source)], { type: `image/${format}` })
      const output = await nativeImage.run(
        input(blob, { kind: 'optimize' }),
        { ...IMAGE_OPTIMIZATION_DEFAULTS, maxLongEdge: 256 },
        bytes
      )
      const decoded = await sharp(output).raw().toBuffer({ resolveWithObject: true })
      expect(decoded.info).toMatchObject({
        width: expectedWidth,
        height: expectedHeight,
        channels: 3,
      })
      expect((await sharp(output).metadata()).format).toBe(format)
    }
  )

  test('combines a transparent crop with a single proportional resize', async () => {
    const source = await raster('webp')
    const output = await nativeImage.run(
      input(source, { kind: 'crop', rect: { left: 0, top: 0, width: 24, height: 12 } }),
      { ...IMAGE_OPTIMIZATION_DEFAULTS, maxLongEdge: 12 },
      bytes
    )
    const { data, info } = await sharp(output).raw().toBuffer({ resolveWithObject: true })
    expect(info).toMatchObject({ width: 12, height: 6, channels: 4 })
    expect(data[3]).toBe(128)
  })

  test('leaves a two-frame APNG unchanged and rejects a required crop', async () => {
    // FFmpeg testsrc, 64x32 at 2 fps, encoded as APNG.
    const fixture =
      'iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAIAAAAt/+nTAAAACXBIWXMAAAABAAAAAQBPJcTWAAAACGFjVEwAAAAC' +
      'AAAAAYSKo+YAAAAaZmNUTAAAAAAAAABAAAAAIAAAAAAAAAAAAAEAAgAA/7jobgAAAQRJREFUeJztmD0TgjAMhpM7' +
      '7mST0dXNn6n/0tHRETacYiGeWmlK9IRAr89loV/J27Q9LggCFGpEIsLweKEZpAnieHw40sTjKIT2kMvBotNBiEp3' +
      'WgFzRs8oNagEzB89o9HwxRFaJuMCrLafGU1C6hmw3X4mnoTUM7B8YgKWcH4Yd4pACCbpDKyCLMCaLMCaLMCaLMCa' +
      'LMCamAB9aWBqunKO0FV0HTvRqMF2C1d42ZG8T2c3qCJLuN/Izwm+lY034TRYYgM14Vman/QRWgVZgDVFV0vl++Dz' +
      'vPUlwP7tDfiluMuXURjfAlx6C67fP4PukagIDmEBgl8/CKP39G+1UbDQoHR3Bzuibl7jHdBDAAAAGmZjVEwAAAAB' +
      'AAAAQAAAAAUAAAAAAAAAGAABAAIAAIu4UAYAAABCZmRBVAAAAAJ4nGP838DAIIGCPrAzvGDAiV4yMKBrQEM/+PHp' +
      'f8Eg8BOffnGQ+Xj1c3xE1sDCMMTBqAcGGgx5DwAAeM4jeTssdKgAAAAASUVORK5CYII='
    const source = new Blob([new Uint8Array(Buffer.from(fixture, 'base64'))], { type: 'image/png' })
    const policy = { ...IMAGE_OPTIMIZATION_DEFAULTS, maxLongEdge: 32 }
    await expect(
      nativeImage.run(input(source, { kind: 'optimize' }), policy, async (result) => result)
    ).resolves.toBeNull()
    await expect(
      nativeImage.run(
        input(source, { kind: 'crop', rect: { left: 0, top: 0, width: 32, height: 24 } }),
        policy,
        bytes
      )
    ).rejects.toMatchObject({ key: K.imageCropPreparationFailed })
  })

  test.each(['jpeg', 'webp'] as const)(
    'encodes a transformed %s with the encoder default and honors an explicit override',
    async (format) => {
      const source = await raster(format)
      const unencoded = Buffer.from(await source.arrayBuffer())
      const policy = { ...IMAGE_OPTIMIZATION_DEFAULTS, maxLongEdge: 32 }
      const make = (quality?: number) =>
        nativeImage.run(input(source, { kind: 'optimize' }), { ...policy, quality }, bytes)
      const oracle = async (quality?: number) =>
        sharp(unencoded)
          .resize(32, 16, { fit: 'fill' })
          .toFormat(format, quality === undefined ? undefined : { quality })
          .toBuffer()
      expect(await make()).toEqual(await oracle())
      expect(await make(62)).toEqual(await oracle(62))
      expect(await oracle(62)).not.toEqual(await oracle())
    }
  )

  test('lossy quality does not affect PNG or force a compliant image encode', async () => {
    const source = await raster('png')
    const policy = { maxLongEdge: 32, quality: 1 }
    const original = input(source, { kind: 'optimize' })
    expect(
      await nativeImage.run(original, { ...policy, maxLongEdge: 64 }, async (r) => r)
    ).toBeNull()
    const make = (quality: number) =>
      nativeImage.run(input(source, { kind: 'optimize' }), { ...policy, quality }, bytes)
    const result = await make(1)
    expect(result).toEqual(await make(100))
    expect(await sharp(result).metadata()).toMatchObject({
      format: 'png',
      width: 32,
      height: 16,
      hasAlpha: true,
      isPalette: false,
    })
  })

  test('resizes a 48 MP JPEG at the default edge', async () => {
    const source = await sharp({
      create: { width: 8064, height: 6048, channels: 3, background: '#ca4820' },
    })
      .jpeg()
      .toBuffer()
    const blob = new Blob([new Uint8Array(source)], { type: 'image/jpeg' })
    const output = await nativeImage.run(input(blob, { kind: 'optimize' }), policies.image, bytes)
    expect(await sharp(output).metadata()).toMatchObject({
      format: 'jpeg',
      width: 3840,
      height: 2880,
    })
  })

  test.each([
    ['png', 5001, 5000],
    ['jpeg', 10001, 6000],
  ] as const)('enforces the native %s input pixel limit', async (format, width, height) => {
    const source = await sharp({ create: { width, height, channels: 3, background: '#123456' } })
      .toFormat(format)
      .toBuffer()
    const blob = new Blob([new Uint8Array(source)], { type: `image/${format}` })
    await expect(
      nativeImage.run(
        input(blob, { kind: 'crop', rect: { left: 0, top: 0, width: 24, height: 24 } }),
        policies.image,
        bytes
      )
    ).rejects.toMatchObject({ key: K.imageCropPixelLimit })
    await expect(
      nativeImage.run(input(blob, { kind: 'optimize' }), policies.image, async (result) => result)
    ).resolves.toBeNull()
  })

  test('does not deliver an original on cancellation', async () => {
    const source = await raster('png')
    const cancellation = new AbortController()
    cancellation.abort()
    await expect(
      nativeImage.run(
        { ...input(source, { kind: 'optimize' }), signal: cancellation.signal },
        policies.image,
        bytes
      )
    ).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe.skipIf(process.env.PSS_TEST_NATIVE_VIDEO !== '1')(
  'real FFmpeg and ffprobe processing',
  () => {
    let directory: string
    let mp4: Blob
    let timed: Blob
    let inputPath: string

    beforeAll(async () => {
      await nativeVideo.verify()
      directory = await mkdtemp(join(tmpdir(), 'pss-native-corpus-'))
      inputPath = join(directory, 'pattern.mp4')
      const timedPath = join(directory, 'timed.mov')
      await execute(
        'ffmpeg',
        [
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          'color=red:size=96x64:rate=24:duration=1',
          '-f',
          'lavfi',
          '-i',
          'sine=frequency=660:sample_rate=48000:duration=1',
          '-vf',
          'drawbox=x=48:y=0:w=48:h=64:color=blue:t=fill',
          '-c:v',
          'libx264',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-metadata:s:a:0',
          'language=pol',
          '-disposition:a:0',
          'default',
          inputPath,
        ],
        deadline()
      )
      await execute(
        'ffmpeg',
        [
          '-v',
          'error',
          '-i',
          inputPath,
          '-map',
          '0:v:0',
          '-c',
          'copy',
          '-timecode',
          '01:02:03:00',
          timedPath,
        ],
        deadline()
      )
      mp4 = Bun.file(inputPath, { type: 'video/mp4' })
      timed = Bun.file(timedPath, { type: 'video/quicktime' })
    })

    afterAll(async () => {
      if (directory) await rm(directory, { recursive: true, force: true })
    })

    async function inspect(output: Buffer, name: string) {
      const path = join(directory, name)
      await writeFile(path, output)
      return {
        path,
        ...JSON.parse(
          await execute(
            'ffprobe',
            ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path],
            deadline()
          )
        ),
      }
    }

    test('remuxes and crops actual media while preserving AAC packets, language and disposition', async () => {
      const remux = await nativeVideo.run(input(mp4, { kind: 'optimize' }), policies.video, bytes)
      expect(remux.indexOf('moov')).toBeLessThan(remux.indexOf('mdat'))
      const output = await nativeVideo.run(
        input(mp4, {
          kind: 'crop',
          rect: { left: 48, top: 0, width: 46, height: 64 },
        }),
        false,
        bytes
      )
      const video = await inspect(output, 'crop.mp4')
      expect(video.streams[0]).toMatchObject({ codec_name: 'h264', width: 46, height: 64 })
      expect(video.streams[1]).toMatchObject({
        codec_name: 'aac',
        tags: { language: 'pol' },
        disposition: { default: 1 },
      })
      expect(Number(video.format.duration)).toBeCloseTo(1, 1)
      const audioHash = (path: string) =>
        execute(
          'ffmpeg',
          [
            '-v',
            'error',
            '-i',
            path,
            '-map',
            '0:a:0',
            '-c',
            'copy',
            '-f',
            'hash',
            '-hash',
            'sha256',
            '-',
          ],
          deadline()
        )
      expect(await audioHash(video.path)).toBe(await audioHash(inputPath))
      const preview = join(directory, 'crop.png')
      await execute(
        'ffmpeg',
        ['-v', 'error', '-i', video.path, '-frames:v', '1', preview],
        deadline()
      )
      const pixel = await sharp(preview)
        .extract({ left: 12, top: 12, width: 1, height: 1 })
        .raw()
        .toBuffer()
      expect(pixel[2]).toBeGreaterThan(pixel[0]! + 150)
    }, 20_000)

    test('keeps linked timecode on optional optimization, reports omission on crop and extracts a real frame', async () => {
      expect(
        await nativeVideo.run(input(timed, { kind: 'optimize' }), policies.video, async (r) => r)
      ).toBeNull()
      const crop = await nativeVideo.run(
        input(timed, { kind: 'crop', rect: { left: 2, top: 2, width: 64, height: 48 } }),
        false,
        async (result) => ({
          omitted: result?.omittedTimecode,
          output: await bytes(result),
        })
      )
      expect(crop.omitted).toBe(true)
      const video = await inspect(crop.output, 'timecode-cropped.mp4')
      expect(video.streams).toHaveLength(1)
      const checksum = async () =>
        createHash('sha256')
          .update(Buffer.from(await timed.arrayBuffer()))
          .digest('hex')
      const before = await checksum()
      const poster = await nativeVideo.run(
        input(timed, { kind: 'poster', timestamp: 0.4 }),
        false,
        bytes
      )
      expect(await sharp(poster).metadata()).toMatchObject({
        format: 'jpeg',
        width: 96,
        height: 64,
      })
      expect(await checksum()).toBe(before)
    }, 20_000)

    test('processes VP9 WebM and protects independent video tracks and captions', async () => {
      const webmPath = join(directory, 'pattern.webm')
      await execute(
        'ffmpeg',
        [
          '-v',
          'error',
          '-i',
          inputPath,
          '-map',
          '0:v:0',
          '-c:v',
          'libvpx-vp9',
          '-pix_fmt',
          'yuv420p',
          webmPath,
        ],
        deadline()
      )
      const webm = Bun.file(webmPath, { type: 'video/webm' })
      const prepared = await nativeVideo.run(
        input(webm, { kind: 'optimize' }),
        policies.video,
        bytes
      )
      expect((await inspect(prepared, 'from-webm.mp4')).streams[0]).toMatchObject({
        codec_type: 'video',
        codec_name: 'h264',
        width: 96,
        height: 64,
      })

      const multiPath = join(directory, 'two-videos.mp4')
      await execute(
        'ffmpeg',
        ['-v', 'error', '-i', inputPath, '-map', '0:v:0', '-map', '0:v:0', '-c', 'copy', multiPath],
        deadline()
      )
      const multi = Bun.file(multiPath, { type: 'video/mp4' })
      expect(
        await nativeVideo.run(
          input(multi, { kind: 'optimize' }),
          policies.video,
          async (result) => result
        )
      ).toBeNull()
      await expect(
        nativeVideo.run(
          input(multi, {
            kind: 'crop',
            rect: { left: 0, top: 0, width: 32, height: 32 },
          }),
          false,
          bytes
        )
      ).rejects.toMatchObject({ key: K.videoProcessingTracks })

      const captionsPath = join(directory, 'captions.srt')
      const captionedPath = join(directory, 'captioned.mkv')
      await writeFile(captionsPath, '1\n00:00:00,000 --> 00:00:00,900\nExample caption\n')
      await execute(
        'ffmpeg',
        [
          '-v',
          'error',
          '-i',
          inputPath,
          '-i',
          captionsPath,
          '-map',
          '0:v:0',
          '-map',
          '1:s:0',
          '-c',
          'copy',
          captionedPath,
        ],
        deadline()
      )
      const captions = Bun.file(captionedPath, { type: 'video/x-matroska' })
      expect(
        await nativeVideo.run(
          input(captions, { kind: 'optimize' }),
          policies.video,
          async (result) => result
        )
      ).toBeNull()
      await expect(
        nativeVideo.run(
          input(captions, {
            kind: 'crop',
            rect: { left: 0, top: 0, width: 32, height: 32 },
          }),
          false,
          bytes
        )
      ).rejects.toMatchObject({ key: K.videoProcessingTracks })
    }, 20_000)

    test('applies video size limits together with audio removal', async () => {
      const silentResize = await nativeVideo.run(
        input(mp4, { kind: 'optimize' }),
        { ...(policies.video || {}), maxLongEdge: 48, maxShortEdge: 32, removeAudio: true },
        bytes
      )
      expect((await inspect(silentResize, 'silent-resize.mp4')).streams).toMatchObject([
        { codec_type: 'video', width: 48, height: 32 },
      ])
    }, 20_000)

    test('removes all audio, and cancellation terminates the native subprocess', async () => {
      const output = await nativeVideo.run(
        input(mp4, { kind: 'optimize', posterTimestamp: 0.25, posterRequired: true }),
        {
          ...(policies.video || {}),
          maxLongEdge: 1920,
          maxShortEdge: 1080,
          maxFrameRate: 60,
          removeAudio: true,
        },
        async (result) => {
          expect(result?.poster?.timestamp).toBe(0.25)
          expect(result?.poster?.size).toBeGreaterThan(0)
          return bytes(result)
        }
      )
      expect(
        (await inspect(output, 'silent.mp4')).streams.map(
          ({ codec_type }: { codec_type: string }) => codec_type
        )
      ).toEqual(['video'])
      const controller = new AbortController()
      const slow = execute(
        'ffmpeg',
        ['-v', 'error', '-re', '-stream_loop', '-1', '-i', inputPath, '-f', 'null', '-'],
        controller.signal
      )
      setTimeout(() => controller.abort(), 50)
      await expect(slow).rejects.toMatchObject({ name: 'AbortError' })
      expect(
        (await readdir(await import('node:os').then((os) => os.tmpdir()))).filter((name) =>
          /^pss-native-[a-zA-Z0-9]{6}$/.test(name)
        )
      ).toEqual([])
    }, 20_000)
  }
)
