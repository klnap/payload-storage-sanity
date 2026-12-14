import { describe, expect, test } from 'bun:test'
import type { Config } from 'payload'
import { sanityStorage } from './plugin'
import { assertNativeImageUploadOptions, nativeVerifier } from './pluginValidation'

const config = (upload: unknown, slug = 'media') =>
  ({ collections: [{ slug, upload, fields: [] }] }) as unknown as Config

describe('assertNativeImageUploadOptions', () => {
  const media = new Set(['media'])

  test('rejects Payload image transforms on a collection that uses server image processing', () => {
    for (const upload of [
      { imageSizes: [{ name: 'thumb', width: 10 }] },
      { resizeOptions: { width: 10 } },
      { formatOptions: { format: 'webp' } },
      { trimOptions: {} },
      { constructorOptions: {} },
      { withMetadata: true },
    ]) {
      expect(() => assertNativeImageUploadOptions(config(upload), media)).toThrow(
        'payload-storage-sanity: remove Payload image transformation options from "media"'
      )
    }
  })

  test('accepts plain, boolean and absent upload configuration', () => {
    for (const upload of [true, false, undefined, {}, { imageSizes: [] }]) {
      expect(() => assertNativeImageUploadOptions(config(upload), media)).not.toThrow()
    }
  })

  test('does not throw a TypeError for upload: null; the readiness check owns that error', () => {
    expect(() => assertNativeImageUploadOptions(config(null), media)).not.toThrow()
  })

  test('ignores collections the plugin does not manage', () => {
    expect(() =>
      assertNativeImageUploadOptions(config({ resizeOptions: { width: 1 } }, 'other'), media)
    ).not.toThrow()
  })
})

describe('upload: null on a configured collection', () => {
  const apply = (collections: unknown[]) =>
    sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    })({ secret: 'test', db: {}, collections } as unknown as Config)

  test('is rejected through the established configuration error', () => {
    expect(() => apply([{ slug: 'media', upload: null, fields: [] }])).toThrow(
      'payload-storage-sanity: configured collection "media" must have upload enabled'
    )
  })

  test('on an unmanaged host collection does not break the plugin', () => {
    expect(() =>
      apply([
        { slug: 'media', upload: true, fields: [] },
        { slug: 'legacy', upload: null, fields: [] },
      ])
    ).not.toThrow()
  })
})

describe('nativeVerifier: native requirements follow the processing configuration', () => {
  const run = async (processing: { image: 'browser' | 'server'; video: 'browser' | 'server' }) => {
    const checked: string[] = []
    const engine = (name: string) => ({
      verify: async () => void checked.push(name),
      run: async () => null,
    })
    await nativeVerifier(processing, {
      image: engine('sharp'),
      video: engine('ffmpeg'),
    } as never)()
    return checked
  }

  test('browser processing checks nothing', async () => {
    expect(await run({ image: 'browser', video: 'browser' })).toEqual([])
  })
  test('server image only needs Sharp, not FFmpeg', async () => {
    expect(await run({ image: 'server', video: 'browser' })).toEqual(['sharp'])
  })
  test('server video only needs FFmpeg, not Sharp', async () => {
    expect(await run({ image: 'browser', video: 'server' })).toEqual(['ffmpeg'])
  })
  test('full server needs both engines', async () => {
    expect(await run({ image: 'server', video: 'server' })).toEqual(['sharp', 'ffmpeg'])
  })
  test('a failing engine surfaces its own error', async () => {
    const failing = {
      image: { verify: async () => Promise.reject(new Error('no sharp')), run: async () => null },
      video: { verify: async () => undefined, run: async () => null },
    }
    await expect(
      nativeVerifier({ image: 'server', video: 'browser' }, failing as never)()
    ).rejects.toThrow('no sharp')
  })
})
