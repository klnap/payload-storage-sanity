import { describe, expect, test } from 'bun:test'
import type { Config } from 'payload'

import { sanityStorage } from '../../../src/payload/plugin'
import { applyPlugin, applyPluginOptions, findMediaField } from '../../helpers/pluginConfig'

describe('sanityStorage collection', () => {
  test('sets defaultPopulate and forceSelect on an upload collection with a custom slug', () => {
    const config = applyPluginOptions([{ slug: 'library', upload: true, fields: [] }], {
      collections: { library: true },
    })
    const library = config.collections?.find((collection) => collection.slug === 'library')

    expect(library?.defaultPopulate).toMatchObject({
      id: true,
      url: true,
      focalX: true,
      sanity: { asset: true },
    })
    expect(library?.forceSelect).toMatchObject({
      sanity: { asset: true },
      sync: true,
      url: true,
      thumbnailURL: true,
    })
  })

  test('defaults list columns and admin thumbnail for upload collections', () => {
    const config = applyPlugin([{ slug: 'media', upload: true, fields: [] }])
    const media = config.collections?.find((c) => c.slug === 'media')

    expect(media).toBeDefined()
    expect(media!.admin?.defaultColumns).toEqual(['filename', 'id', 'updatedAt'])
    expect(media!.admin?.useAsTitle).toBe('title')

    const upload = media!.upload
    expect(typeof upload).toBe('object')
    expect(typeof (upload as { adminThumbnail?: unknown }).adminThumbnail).toBe('function')
    expect((upload as { displayPreview?: boolean }).displayPreview).toBe(true)
    expect(media?.fields?.some((f) => 'name' in f && f.name === 'sanityStablePreview')).toBe(false)
    expect(media?.fields?.some((f) => 'name' in f && f.name === 'sanityAssetList')).toBe(false)
  })

  test('uses an existing title, respects explicit labels and handles disabled title input', () => {
    const config = applyPluginOptions(
      [
        { slug: 'library', upload: true, fields: [{ name: 'title', type: 'text' }] },
        { slug: 'files', upload: true, fields: [], admin: { useAsTitle: 'filename' } },
        { slug: 'untitled', upload: true, fields: [] },
      ],
      { collections: { library: true, files: true, untitled: { admin: { titleInput: false } } } }
    )
    const label = (slug: string) =>
      config.collections?.find((c) => c.slug === slug)?.admin?.useAsTitle
    expect(label('library')).toBe('title')
    expect(label('files')).toBe('filename')
    expect(label('untitled')).toBe('id')
  })

  test('sets disableLocalStorage on configured upload collections', () => {
    const config = applyPlugin([
      { slug: 'media', upload: true, fields: [] },
      { slug: 'pages', fields: [] },
    ])

    const media = config.collections?.find((c) => c.slug === 'media')
    expect(media?.upload).toMatchObject({
      disableLocalStorage: true,
      crop: true,
      focalPoint: true,
      hideRemoveFile: false,
    })
    const uploadConfig = media?.upload
    expect((uploadConfig as { imageSizes?: unknown }).imageSizes).toBeUndefined()

    const pages = config.collections?.find((c) => c.slug === 'pages')
    expect(pages?.upload).toBeUndefined()
  })

  test('omits Payload image sizes when Sharp is unavailable', () => {
    const config = applyPlugin([
      {
        slug: 'media',
        upload: {
          imageSizes: [{ name: 'thumbnail', width: 400, height: 300 }],
        },
        fields: [],
      },
    ])
    const media = config.collections?.find((c) => c.slug === 'media')
    expect((media?.upload as { imageSizes?: unknown })?.imageSizes).toBeUndefined()
  })

  test('suppresses Payload image sizes when Sharp is configured', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    })
    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      sharp: (() => ({})) as NonNullable<Config['sharp']>,
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config)
    const media = config.collections?.find((c) => c.slug === 'media')
    expect((media?.upload as { imageSizes?: unknown })?.imageSizes).toEqual([])
  })

  test('raises Payload upload fileSize from uploadMaxSize limits', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      uploadMaxSize: { default: 10, byType: { video: 500 } },
      collections: { media: true },
    })

    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config)

    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    expect(config.upload?.limits?.fileSize).toBe(500)
  })

  test('injects plain alt text field when localization locales are missing', () => {
    const config = applyPlugin([{ slug: 'media', upload: true, fields: [] }])
    const media = config.collections?.find((c) => c.slug === 'media')
    const altGroup = findMediaField(media, 'alt', 'group')
    const altText = findMediaField(media, 'alt', 'text')
    expect(altGroup).toBeUndefined()
    expect(altText).toBeDefined()
  })

  test('injects alt group when collections.media is true shorthand and localization is set', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    })

    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      localization: {
        locales: [
          { code: 'pl', label: 'Polish' },
          { code: 'en', label: 'English' },
        ],
        defaultLocale: 'pl',
      },
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config)

    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    const media = config.collections?.find((c) => c.slug === 'media')
    const altField = findMediaField(media, 'alt', 'group') as
      | { fields?: { name: string }[] }
      | undefined

    expect(altField).toBeDefined()
    expect(altField?.fields?.map((f) => f.name)).toEqual(['pl', 'en'])
    const plField = altField?.fields?.find((f) => f.name === 'pl')
    expect(plField).toMatchObject({ required: false })
  })

  test('skips alt injection when alt.enabled is false', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: { alt: { enabled: false } } },
    })

    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      localization: {
        locales: [{ code: 'pl' }],
        defaultLocale: 'pl',
      },
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as unknown as Config)

    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    const media = config.collections?.find((c) => c.slug === 'media')
    const altField = media?.fields?.find(
      (f) => 'name' in f && f.name === 'alt' && f.type === 'group'
    )
    expect(altField).toBeUndefined()
  })

  test('sets required on locale subfields when alt.required is true', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: { alt: { required: true } } },
    })

    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      localization: {
        locales: [{ code: 'pl' }, { code: 'en' }],
        defaultLocale: 'pl',
      },
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as unknown as Config)

    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    const media = config.collections?.find((c) => c.slug === 'media')
    const altField = findMediaField(media, 'alt', 'group') as
      | { fields?: { required?: boolean }[] }
      | undefined

    expect(altField?.fields?.every((f) => f.required === true)).toBe(true)
  })

  test('skips alt injection when collection already defines alt', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    })

    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      localization: {
        locales: [{ code: 'pl' }],
        defaultLocale: 'pl',
      },
      collections: [
        {
          slug: 'media',
          upload: true,
          fields: [{ name: 'alt', type: 'text', localized: true }],
        },
      ],
    } as unknown as Config)

    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    const media = config.collections?.find((c) => c.slug === 'media')
    const altOnCollection = findMediaField(media, 'alt')
    expect(altOnCollection).toBeDefined()
    expect(altOnCollection?.type).toBe('text')
  })

  test('respects crop and focalPoint from collection upload config', () => {
    const config = applyPlugin([
      {
        slug: 'media',
        upload: { crop: true, focalPoint: true, staticDir: 'media' },
        fields: [],
      },
    ])

    const media = config.collections?.find((c) => c.slug === 'media')
    expect(media?.upload).toMatchObject({
      crop: true,
      focalPoint: true,
    })
  })

  test('respects disableLocalStorage override', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: { disableLocalStorage: false } },
    })

    const result = plugin({
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: { staticDir: 'media' }, fields: [] }],
    } as Config)

    if (result instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    const media = result.collections?.find((c) => c.slug === 'media')
    expect(media?.upload).toMatchObject({ disableLocalStorage: false })
  })
})
