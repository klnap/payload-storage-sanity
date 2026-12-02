import { describe, expect, test } from 'bun:test'
import { cloudStoragePlugin } from '@payloadcms/plugin-cloud-storage'
import type { CollectionConfig, Config, Field } from 'payload'

import { sanityStorage } from '../../src/payload/plugin'
import { enTestT } from '../helpers/enTestT'

function collectFields(fields: Field[] | undefined): Field[] {
  if (!fields) return []
  const out: Field[] = []
  for (const field of fields) {
    if (field.type === 'tabs' && 'tabs' in field && Array.isArray(field.tabs)) {
      for (const tab of field.tabs) {
        out.push(...collectFields(tab.fields))
      }
      continue
    }
    if (field.type === 'row' && 'fields' in field && Array.isArray(field.fields)) {
      out.push(...collectFields(field.fields))
      continue
    }
    out.push(field)
  }
  return out
}

function findMediaField(
  media: CollectionConfig | undefined,
  name: string,
  type?: Field['type']
): Field | undefined {
  return collectFields(media?.fields).find(
    (f) => 'name' in f && f.name === name && (type == null || f.type === type)
  )
}

function applyPlugin(collections: Config['collections']): Config {
  return applyPluginOptions(collections)
}

function applyPluginOptions(
  collections: Config['collections'],
  options: Omit<Parameters<typeof sanityStorage>[0], 'projectId' | 'dataset' | 'token'> = {},
  hostConfig: Pick<Config, 'bodyParser' | 'upload'> = {}
): Config {
  const plugin = sanityStorage({
    projectId: 'demo',
    dataset: 'production',
    token: 'token',
    collections: { media: true },
    ...options,
  })

  const incoming = {
    secret: 'test',
    db: {} as Config['db'],
    collections,
    ...hostConfig,
  } as Config

  const result = plugin(incoming)
  if (result instanceof Promise) {
    throw new Error('expected sync plugin result')
  }
  return result
}

describe('sanityStorage', () => {
  test('registers the versioned external upload protocol without exposing its secret', () => {
    const secret = 'a test secret with at least thirty-two bytes'
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
      upload: {
        transport: {
          endpoint: 'https://uploads.example.test/v1/upload',
          maxSizeBytes: 50 * 1024 * 1024,
          protocolVersion: 1,
          secret,
        },
      },
    })
    const config = plugin({
      secret: 'test',
      serverURL: 'https://payload.example.test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config)
    const sessionCollection = config.collections?.find(
      (collection) => collection.slug === 'sanity-upload-sessions'
    )
    expect(sessionCollection?.admin?.hidden).toBe(true)
    expect(sessionCollection?.fields.some((field) => 'name' in field && field.name === 'id')).toBe(
      true
    )
    expect(config.endpoints?.map(({ path }) => path)).toContain('/sanity-storage/upload/tickets')
    expect(config.endpoints?.map(({ path }) => path)).toContain('/sanity-storage/upload/claim')
    expect(config.admin?.custom?.sanityStorageUpload).toEqual({
      endpoint: 'https://uploads.example.test/v1/upload',
      maxSizeBytes: 50 * 1024 * 1024,
      protocolVersion: 1,
      ticketPath: '/sanity-storage/upload/tickets',
    })
    expect(JSON.stringify(config.admin?.custom)).not.toContain(secret)
  })

  test('rejects external upload without a trusted public serverURL or the transaction store', async () => {
    const options = {
      upload: {
        transport: {
          endpoint: 'https://uploads.example.test/v1/upload',
          maxSizeBytes: 50 * 1024 * 1024,
          protocolVersion: 1 as const,
          secret: 'a test secret with at least thirty-two bytes',
        },
      },
    }
    expect(() =>
      sanityStorage({
        projectId: 'demo',
        dataset: 'production',
        token: 'token',
        ...options,
      })({
        secret: 'test',
        db: {} as Config['db'],
        collections: [{ slug: 'media', upload: true, fields: [] }],
      } as Config)
    ).toThrow(/serverURL/)
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
      ...options,
    })
    const config = plugin({
      secret: 'test',
      serverURL: 'https://payload.example.test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config)
    await expect(config.onInit?.({ db: { name: 'sqlite' } } as never)).rejects.toThrow(
      /PostgreSQL transaction adapter/
    )
  })

  test('rejects direct HTTP uploads with delete-on-webhook synchronization', () => {
    expect(() =>
      sanityStorage({
        projectId: 'demo',
        dataset: 'production',
        token: 'token',
        collections: { media: true },
        upload: {
          transport: {
            endpoint: 'https://uploads.example.test/v1/upload',
            maxSizeBytes: 50 * 1024 * 1024,
            protocolVersion: 1,
            secret: 'a test secret with at least thirty-two bytes',
          },
        },
        sync: {
          enabled: true,
          webhook: { secret: 'webhook-test-secret' },
          onDeleted: 'delete',
        },
      })({
        secret: 'test',
        serverURL: 'https://payload.example.test',
        db: {} as Config['db'],
        collections: [{ slug: 'media', upload: true, fields: [] }],
      } as Config)
    ).toThrow(/cannot be combined with `upload\.transport`/)
  })

  test('allows the delete policy when no webhook is configured', () => {
    expect(() =>
      sanityStorage({
        projectId: 'demo',
        dataset: 'production',
        token: 'token',
        collections: { media: true },
        upload: {
          transport: {
            endpoint: 'https://uploads.example.test/v1/upload',
            maxSizeBytes: 50 * 1024 * 1024,
            protocolVersion: 1,
            secret: 'a test secret with at least thirty-two bytes',
          },
        },
        sync: { enabled: false, onDeleted: 'delete' },
      })({
        secret: 'test',
        serverURL: 'https://payload.example.test',
        db: {} as Config['db'],
        collections: [{ slug: 'media', upload: true, fields: [] }],
      } as Config)
    ).not.toThrow()
  })

  test('loads admin styles through a provider and preserves host providers', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    })
    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
      admin: { components: { providers: ['./HostProvider'] } },
    } as Config)

    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    expect(config.admin?.components?.providers).toEqual([
      './HostProvider',
      { path: '@klnap/payload-storage-sanity/admin#SanityStorageStyles' },
    ])
  })

  test('discovers upload collections with boolean and object upload config', () => {
    const config = applyPluginOptions(
      [
        { slug: 'media', upload: true, fields: [] },
        { slug: 'documents', upload: { staticDir: '/tmp/documents' }, fields: [] },
        { slug: 'pages', fields: [] },
      ],
      { collections: undefined }
    )

    expect(config.collections?.find(({ slug }) => slug === 'media')?.upload).toMatchObject({
      adapter: 'sanity',
    })
    expect(config.collections?.find(({ slug }) => slug === 'documents')?.upload).toMatchObject({
      adapter: 'sanity',
    })
    expect(config.collections?.find(({ slug }) => slug === 'pages')?.upload).toBeUndefined()
  })

  test('does not require Sharp for default Sanity storage and rejects ignored Sharp-only options', () => {
    const configured = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    })({
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config)
    expect(configured.collections?.find(({ slug }) => slug === 'media')?.upload).toMatchObject({
      crop: true,
    })

    expect(() =>
      sanityStorage({
        projectId: 'demo',
        dataset: 'production',
        token: 'token',
        collections: { media: true },
      })({
        secret: 'test',
        db: {} as Config['db'],
        collections: [{ slug: 'media', upload: { resizeOptions: { width: 400 } }, fields: [] }],
      } as Config)
    ).toThrow(/upload\.resizeOptions requires Payload Sharp processing/)
  })

  test('limits explicit collection selection and preserves mixed options', () => {
    const config = applyPluginOptions(
      [
        { slug: 'media', upload: true, fields: [] },
        { slug: 'documents', upload: true, fields: [] },
        { slug: 'products', upload: true, fields: [] },
      ],
      {
        collections: {
          media: true,
          documents: { folder: 'website/documents' },
        },
      }
    )

    expect(config.collections?.find(({ slug }) => slug === 'media')?.upload).toMatchObject({
      adapter: 'sanity',
    })
    expect(config.collections?.find(({ slug }) => slug === 'documents')?.upload).toMatchObject({
      adapter: 'sanity',
    })
    expect(config.collections?.find(({ slug }) => slug === 'products')?.upload).toBe(true)
  })

  test('enabled: false and false exclude a collection without touching its upload config', () => {
    const config = applyPluginOptions(
      [
        { slug: 'media', upload: true, fields: [] },
        { slug: 'documents', upload: true, fields: [] },
        { slug: 'privateFiles', upload: true, fields: [] },
      ],
      {
        collections: {
          media: { enabled: true },
          documents: { enabled: false, folder: 'ignored' },
          privateFiles: false,
        },
      }
    )

    expect(config.collections?.find(({ slug }) => slug === 'media')?.upload).toMatchObject({
      adapter: 'sanity',
    })
    for (const slug of ['documents', 'privateFiles']) {
      const collection = config.collections?.find((entry) => entry.slug === slug)
      expect(collection?.upload).toBe(true)
      expect(collection?.fields).toEqual([])
      expect(collection?.hooks?.afterChange ?? []).toHaveLength(0)
    }
  })

  test('object without enabled and {} enable with defaults', () => {
    const config = applyPluginOptions(
      [
        { slug: 'media', upload: true, fields: [] },
        { slug: 'documents', upload: true, fields: [] },
      ],
      { collections: { media: {}, documents: { folder: 'website/documents' } } }
    )

    for (const slug of ['media', 'documents']) {
      expect(config.collections?.find((entry) => entry.slug === slug)?.upload).toMatchObject({
        adapter: 'sanity',
      })
    }
  })

  test('excluded collection with its own storage adapter is left alone, not rejected', () => {
    const customUpload = { staticDir: '/tmp/private', adapter: () => ({}) }
    const config = applyPluginOptions(
      [
        { slug: 'media', upload: true, fields: [] },
        { slug: 'privateFiles', upload: customUpload, fields: [] } as unknown as CollectionConfig,
      ],
      { collections: { media: true, privateFiles: { enabled: false } } }
    )

    expect(config.collections?.find((entry) => entry.slug === 'privateFiles')?.upload).toBe(
      customUpload as never
    )
  })

  test('explicit map never includes unlisted collections, and excluded typos still fail', () => {
    const config = applyPluginOptions(
      [
        { slug: 'media', upload: true, fields: [] },
        { slug: 'products', upload: true, fields: [] },
      ],
      { collections: { media: true } }
    )
    expect(config.collections?.find(({ slug }) => slug === 'products')?.upload).toBe(true)

    expect(() =>
      applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
        collections: { mediaa: false } as never,
      })
    ).toThrow(/does not exist/)
  })

  test('rejects a non-boolean enabled flag', () => {
    expect(() =>
      sanityStorage({
        projectId: 'demo',
        dataset: 'production',
        token: 'token',
        collections: { media: { enabled: 'yes' as never } },
      })
    ).toThrow(/enabled.*boolean/)
  })

  test('treats an empty mapping and no eligible uploads as a no-op', () => {
    const incoming = {
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config
    expect(
      sanityStorage({
        projectId: 'demo',
        dataset: 'production',
        token: 'token',
        collections: {},
      })(incoming)
    ).toBe(incoming)

    const noUploads = { ...incoming, collections: [{ slug: 'pages', fields: [] }] } as Config
    expect(
      sanityStorage({
        projectId: 'demo',
        dataset: 'production',
        token: 'token',
      })(noUploads)
    ).toBe(noUploads)

    const externallyStored = {
      ...incoming,
      collections: [{ slug: 'media', upload: { adapter: 's3' }, fields: [] }],
    } as Config
    expect(
      sanityStorage({
        projectId: 'demo',
        dataset: 'production',
        token: 'token',
      })(externallyStored)
    ).toBe(externallyStored)
  })

  test('mode off keeps the Payload upload adapter unregistered', () => {
    const config = applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
      mode: 'off',
    })
    const media = config.collections?.find(({ slug }) => slug === 'media')
    expect(media?.upload).not.toHaveProperty('adapter')
  })

  test('rejects unknown slugs, non-upload collections, and existing adapters', () => {
    const options = {
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    } as const
    const plugin = sanityStorage(options)
    const base = { secret: 'test', db: {} as Config['db'] }

    expect(() => plugin({ ...base, collections: [] } as Config)).toThrow(
      'configured collection "media" does not exist'
    )
    expect(() =>
      plugin({
        ...base,
        collections: [{ slug: 'media', fields: [] }],
      } as Config)
    ).toThrow('configured collection "media" must have upload enabled')
    expect(() =>
      plugin({
        ...base,
        collections: [{ slug: 'media', upload: { adapter: 's3' }, fields: [] }],
      } as Config)
    ).toThrow('collection "media" already has a storage adapter')
  })

  test('does not silently replace another Payload cloud adapter in either plugin order', async () => {
    const otherAdapter = () => ({
      name: 'other',
      handleUpload: async () => {},
      handleDelete: async () => {},
      staticHandler: async () => new Response(),
    })
    const otherStorage = cloudStoragePlugin({
      collections: { media: { adapter: otherAdapter } },
    })
    const incoming = {
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config
    const sanity = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    })

    expect(() => sanity(otherStorage(incoming))).toThrow(
      'collection "media" already has a storage adapter'
    )

    const reversed = otherStorage(sanity(incoming))
    if (reversed instanceof Promise) {
      throw new Error('expected sync plugin result')
    }
    await expect(reversed.onInit?.({ config: reversed } as never)).rejects.toThrow(
      'another storage plugin replaced the adapter for collection "media"'
    )
  })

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
    expect(media!.admin?.useAsTitle).toBe('id')

    const upload = media!.upload
    expect(typeof upload).toBe('object')
    expect(typeof (upload as { adminThumbnail?: unknown }).adminThumbnail).toBe('function')
    expect((upload as { displayPreview?: boolean }).displayPreview).toBe(true)
    expect(media?.fields?.some((f) => 'name' in f && f.name === 'sanityStablePreview')).toBe(false)
    expect(media?.fields?.some((f) => 'name' in f && f.name === 'sanityAssetList')).toBe(false)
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

  test('registers webhook and reconcile endpoints when sync is enabled', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
      sync: {
        enabled: true,
        webhook: { secret: 'secret' },
      },
    })

    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config)

    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    const paths = (config.endpoints ?? []).map((endpoint) => endpoint.path)
    expect(paths).toContain('/sanity-storage/sync/webhook')
    expect(paths).toContain('/sanity-storage/sync/reconcile')
  })

  test('rejects configured upload collections missing from earlier plugin config', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    })

    expect(() =>
      plugin({
        secret: 'test',
        db: {} as Config['db'],
        collections: [],
      } as Config)
    ).toThrow('configured collection "media" does not exist in Payload config')
  })

  test('rejects host endpoints that shadow Sanity sync routes', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
      sync: { enabled: true, webhook: { secret: 'secret' } },
    })

    expect(() =>
      plugin({
        secret: 'test',
        db: {} as Config['db'],
        collections: [{ slug: 'media', upload: true, fields: [] }],
        endpoints: [
          {
            path: '/sanity-storage/sync/webhook',
            method: 'post',
            handler: async () => Response.json({ host: true }),
          },
        ],
      } as Config)
    ).toThrow('endpoint POST /sanity-storage/sync/webhook conflicts with a host endpoint')
  })

  test('rejects host collisions with the media usage endpoint', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    })

    expect(() =>
      plugin({
        secret: 'test',
        db: {} as Config['db'],
        collections: [
          {
            slug: 'media',
            upload: true,
            fields: [],
          },
        ],
        endpoints: [
          {
            path: '/sanity-storage/usage/media/:id',
            method: 'get',
            handler: async () => Response.json({ host: true }),
          },
        ],
      } as Config)
    ).toThrow('endpoint GET /sanity-storage/usage/media/:id conflicts with a host endpoint')
  })

  test('does not register sync endpoints when sync is disabled', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
      sync: {
        webhook: { secret: 'secret' },
      },
    })

    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config)

    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    const paths = (config.endpoints ?? []).map((endpoint) => endpoint.path)
    expect(paths).not.toContain('/sanity-storage/sync/webhook')
    expect(paths).not.toContain('/sanity-storage/sync/reconcile')
  })

  test('replaces cloud-storage afterChange tail with chained upload rollback hook in full mode', () => {
    const config = applyPlugin([{ slug: 'media', upload: true, fields: [] }])
    const media = config.collections?.find((c) => c.slug === 'media')
    const afterChangeHooks = media?.hooks?.afterChange ?? []

    // Upload persistence runs first; lifecycle cleanup is a separate afterChange hook.
    expect(afterChangeHooks.length).toBe(2)
  })

  test('enables safe Sanity asset cleanup by default and supports an explicit opt-out', () => {
    const enabled = applyPlugin([{ slug: 'media', upload: true, fields: [] }])
    expect(enabled.collections?.some(({ slug }) => slug === 'sanity-storage-asset-cleanup')).toBe(
      true
    )
    expect(enabled.endpoints?.some(({ path }) => path === '/sanity-storage/assets/reconcile')).toBe(
      true
    )

    const disabled = applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
      deleteSanityAssets: false,
    })
    expect(disabled.collections?.some(({ slug }) => slug === 'sanity-storage-asset-cleanup')).toBe(
      false
    )
    expect(
      disabled.endpoints?.some(({ path }) => path === '/sanity-storage/assets/reconcile')
    ).toBe(false)
  })

  test('registers dedupe hooks only when dedupeUploads is true', () => {
    const withDefault = applyPlugin([{ slug: 'media', upload: true, fields: [] }])
    const withDedupe = applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
      dedupeUploads: true,
    })
    const withoutDedupe = applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
      dedupeUploads: false,
    })

    const defaultMedia = withDefault.collections?.find((c) => c.slug === 'media')
    const onMedia = withDedupe.collections?.find((c) => c.slug === 'media')
    const offMedia = withoutDedupe.collections?.find((c) => c.slug === 'media')

    expect(defaultMedia?.hooks?.beforeChange?.length ?? 0).toBe(
      offMedia?.hooks?.beforeChange?.length ?? 0
    )
    expect(defaultMedia?.hooks?.afterOperation?.length ?? 0).toBe(
      offMedia?.hooks?.afterOperation?.length ?? 0
    )
    expect(onMedia?.hooks?.beforeChange?.length ?? 0).toBeGreaterThan(
      offMedia?.hooks?.beforeChange?.length ?? 0
    )
    expect(onMedia?.hooks?.afterOperation?.length ?? 0).toBeGreaterThan(
      offMedia?.hooks?.afterOperation?.length ?? 0
    )
  })

  test('does not register dedupe hooks in fields-only mode even when dedupeUploads is true', () => {
    const fieldsOnly = applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
      mode: 'fields-only',
      dedupeUploads: true,
    })
    const fullWithDedupe = applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
      dedupeUploads: true,
    })

    const fieldsOnlyMedia = fieldsOnly.collections?.find((c) => c.slug === 'media')
    const fullMedia = fullWithDedupe.collections?.find((c) => c.slug === 'media')

    expect(fieldsOnlyMedia?.hooks?.beforeChange?.length ?? 0).toBeLessThan(
      fullMedia?.hooks?.beforeChange?.length ?? 0
    )
    expect(fieldsOnlyMedia?.hooks?.afterOperation?.length ?? 0).toBeLessThan(
      fullMedia?.hooks?.afterOperation?.length ?? 0
    )
  })

  test('registers delete afterOperation normalizer when reference guard is enabled', () => {
    const config = applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
      deleteSanityAssets: false,
    })
    const media = config.collections?.find((c) => c.slug === 'media')
    const afterOperationHooks = media?.hooks?.afterOperation ?? []

    expect(afterOperationHooks.length).toBeGreaterThanOrEqual(1)
  })

  test('reference-integrity hook rejects referenced media deletion', async () => {
    const config = applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
      deleteSanityAssets: false,
    })

    const media = config.collections?.find((c) => c.slug === 'media')
    const beforeDeleteHooks = media?.hooks?.beforeDelete ?? []

    expect(beforeDeleteHooks.length).toBe(1)

    // The guard rejects deletion before Payload removes the media row.
    const req = {
      transactionID: 'tx-1',
      t: enTestT,
      payload: {
        db: {
          packageName: '@payloadcms/db-postgres',
          sessions: {
            'tx-1': {
              db: {
                execute: async (query: string) =>
                  query === 'show transaction_isolation'
                    ? { rows: [{ transaction_isolation: 'read committed' }] }
                    : { rows: [] },
              },
            },
          },
        },
        config: {
          collections: [
            { slug: 'media', fields: [], flattenedFields: [], upload: true },
            {
              slug: 'pages',
              fields: [{ name: 'cover', type: 'upload', relationTo: 'media' }],
              flattenedFields: [],
            },
          ],
          routes: { admin: '/admin', api: '/api' },
          serverURL: 'http://localhost:3000',
        },
        find: async () => ({ docs: [{ id: 1 }], totalDocs: 1 }),
      },
    }

    const beforeDeleteHook = beforeDeleteHooks[0]
    if (!beforeDeleteHook) throw new Error('Expected reference-integrity hook')
    await expect(
      beforeDeleteHook({ id: 1, req } as unknown as Parameters<typeof beforeDeleteHook>[0])
    ).rejects.toThrow('Cannot delete')
  })

  test.each(['fields-only', 'off'] as const)(
    'keeps reference protection enabled by default in %s mode',
    (mode) => {
      const config = applyPluginOptions(
        [
          { slug: 'media', upload: true, fields: [] },
          {
            slug: 'articles',
            fields: [{ name: 'asset', type: 'relationship', relationTo: 'media' }],
          },
        ],
        { mode }
      )
      const media = config.collections?.find((collection) => collection.slug === 'media')
      const articles = config.collections?.find((collection) => collection.slug === 'articles')

      expect(media?.hooks?.beforeDelete).toHaveLength(1)
      expect(articles?.hooks?.beforeChange?.length).toBeGreaterThan(0)
    }
  )

  test('skips reference-integrity hook when preventDeleteWhenReferenced is false', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
      preventDeleteWhenReferenced: false,
      deleteSanityAssets: false,
    })

    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config)

    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    const media = config.collections?.find((c) => c.slug === 'media')
    const beforeDeleteHooks = media?.hooks?.beforeDelete ?? []

    expect(beforeDeleteHooks.length).toBe(0)
  })

  test('skips reference-integrity hook when collection-level preventDeleteWhenReferenced is false', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: { preventDeleteWhenReferenced: false } },
      preventDeleteWhenReferenced: true,
      deleteSanityAssets: false,
    })

    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config)

    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    const media = config.collections?.find((c) => c.slug === 'media')
    const beforeDeleteHooks = media?.hooks?.beforeDelete ?? []

    expect(beforeDeleteHooks.length).toBe(0)
  })

  test('registers upload busy shield on beforeDocumentControls by default', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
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

    const media = config.collections?.find((c) => c.slug === 'media')
    expect(media?.admin?.components?.edit?.beforeDocumentControls).toContain(
      '@klnap/payload-storage-sanity/admin#MediaUploadBusyShield'
    )
  })

  test('skips upload busy shield when admin.uploadBusyShield is false', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      admin: { uploadBusyShield: false },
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

    const media = config.collections?.find((c) => c.slug === 'media')
    const controls = media?.admin?.components?.edit?.beforeDocumentControls ?? []
    expect(controls).not.toContain('@klnap/payload-storage-sanity/admin#MediaUploadBusyShield')
  })

  test('injects Asset | References tabs, hidden sync/sanity, and custom Upload', () => {
    const config = applyPlugin([{ slug: 'media', upload: true, fields: [] }])
    const media = config.collections?.find((c) => c.slug === 'media')
    const tabs = media?.fields?.find((f) => f.type === 'tabs')
    expect(tabs).toBeDefined()
    const labels = tabs && 'tabs' in tabs ? tabs.tabs?.map((tab) => tab.label) : []
    const t = ((key: string) => key) as never
    expect(labels?.map((label) => (typeof label === 'function' ? label({ t }) : label))).toEqual([
      'Asset',
      'References',
    ])
    const sanityGroup = media?.fields?.find(
      (f) => 'name' in f && f.name === 'sanity' && f.type === 'group'
    )
    expect(sanityGroup).toBeDefined()
    expect(
      sanityGroup &&
        'admin' in sanityGroup &&
        sanityGroup.admin &&
        'hidden' in sanityGroup.admin &&
        sanityGroup.admin.hidden
    ).toBe(true)
    expect(sanityGroup && 'hidden' in sanityGroup && sanityGroup.hidden === true).toBe(false)
    const sanityFields =
      sanityGroup && 'fields' in sanityGroup && Array.isArray(sanityGroup.fields)
        ? sanityGroup.fields
        : []
    expect(sanityFields.some((f) => 'name' in f && f.name === 'asset' && f.type === 'json')).toBe(
      true
    )
    const tabFields = tabs && 'tabs' in tabs ? tabs.tabs?.flatMap((t) => t.fields ?? []) : []
    expect(tabFields?.some((f) => 'name' in f && f.name === 'mediaReferences')).toBe(true)
    expect(media?.fields?.some((f) => 'name' in f && f.name === 'mediaUsageInspector')).toBe(false)
    const sync = media?.fields?.find((f) => 'name' in f && f.name === 'sync')
    expect(sync).toBeDefined()
    expect(sync && 'hidden' in sync && sync.hidden === true).toBe(true)
    expect(media?.admin?.components?.edit?.Upload).toMatchObject({
      path: '@klnap/payload-storage-sanity/admin#AssetUpload',
      clientProps: {
        deferLocalImageCrop: false,
        filenameTitleFallback: true,
        savePosterWithDocument: true,
        titleInput: true,
        serveVideoSource: true,
        imageOptimization: { maxLongEdge: 4096 },
        videoOptimization: { maxLongEdge: 1920, maxShortEdge: 1080, maxFrameRate: 60 },
      },
    })
    expect(media?.fields?.some((f) => 'name' in f && f.name === '_objectKey')).toBe(false)
    const rootSanityCount =
      media?.fields?.filter((f) => 'name' in f && f.name === 'sanity').length ?? 0
    expect(rootSanityCount).toBe(1)
  })
  test('keeps the original upload path when optimization is explicitly disabled', () => {
    for (const optimization of [false, { video: false }] as const) {
      const config = applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
        optimization,
      })
      expect(
        config.collections?.find(({ slug }) => slug === 'media')?.admin?.components?.edit?.Upload
      ).toMatchObject({ clientProps: { videoOptimization: false, savePosterWithDocument: true } })
    }
  })
  test('scopes the default to full storage mode', () => {
    for (const mode of ['fields-only', 'off'] as const) {
      const collections = [
        { slug: 'media', upload: true, fields: [] },
      ] satisfies Config['collections']
      expect(() => applyPluginOptions(collections, { mode, optimization: {} })).not.toThrow()
      expect(() =>
        applyPluginOptions(collections, { mode, optimization: { video: { maxFrameRate: 30 } } })
      ).toThrow('optimization.video requires storage mode "full"')
    }
  })
  test('passes resolved video policy and upload limits as serializable admin props', () => {
    const config = applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
      optimization: {
        video: { maxFrameRate: 30, removeAudio: true, bitrate: 4_000_000 },
      },
      uploadMaxSize: { byType: { video: 25_000_000 } },
    })
    expect(
      config.collections?.find(({ slug }) => slug === 'media')?.admin?.components?.edit?.Upload
    ).toMatchObject({
      clientProps: {
        videoOptimization: {
          maxLongEdge: 1920,
          maxShortEdge: 1080,
          maxFrameRate: 30,
          removeAudio: true,
          bitrate: 4_000_000,
        },
        videoMaxOutputBytes: 25_000_000,
      },
    })
  })
  test('serializes independent image policy and limits for the upload field', () => {
    const config = applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
      optimization: { image: { maxLongEdge: 3000 }, video: false },
      uploadMaxSize: { byType: { image: 8_000_000 } },
    })
    expect(
      config.collections?.find(({ slug }) => slug === 'media')?.admin?.components?.edit?.Upload
    ).toMatchObject({
      clientProps: {
        imageOptimization: { maxLongEdge: 3000 },
        imageMaxOutputBytes: 8_000_000,
        videoOptimization: false,
      },
    })
  })
  test('uses Payload multipart limits for internally uploaded prepared videos', () => {
    const config = applyPluginOptions(
      [{ slug: 'media', upload: true, fields: [] }],
      { optimization: { video: { maxFrameRate: 30 } } },
      { bodyParser: { limits: { fileSize: 10_000_000 } } }
    )
    expect(
      config.collections?.find(({ slug }) => slug === 'media')?.admin?.components?.edit?.Upload
    ).toMatchObject({ clientProps: { videoMaxOutputBytes: 10_000_000 } })
  })
  test('registers project usage for the built-in collection toolbar and preserves custom lists', () => {
    const collections = [
      { slug: 'library', upload: true, fields: [] },
      {
        slug: 'custom',
        upload: true,
        fields: [],
        admin: {
          components: { views: { list: { Component: 'custom-list', actions: ['custom-action'] } } },
        },
      },
      { slug: 'other', upload: true, fields: [] },
    ] satisfies Config['collections']
    const selected = { library: true, custom: true, other: false }
    const defaults = applyPluginOptions(collections, { collections: selected })
    const list = (config: Config, slug: string) =>
      config.collections?.find((collection) => collection.slug === slug)?.admin?.components?.views
        ?.list
    expect(defaults.endpoints?.filter(({ path }) => path === '/sanity-storage/usage')).toHaveLength(
      1
    )
    expect(list(defaults, 'library')).toMatchObject({
      Component: {
        path: '@klnap/payload-storage-sanity/admin#GalleryList',
        clientProps: { gallery: true },
      },
      actions: [{ path: '@klnap/payload-storage-sanity/admin#SanityUsageAction' }],
    })
    expect(list(defaults, 'custom')).toEqual({
      Component: 'custom-list',
      actions: ['custom-action'],
    })
    expect(list(defaults, 'other')).toBeUndefined()
    const off = applyPluginOptions(collections, { collections: selected, admin: { usage: false } })
    expect(off.endpoints?.some(({ path }) => path === '/sanity-storage/usage')).toBe(false)
    expect(list(off, 'library')?.actions).toBeUndefined()

    const access = () => true
    const config = applyPluginOptions(collections, {
      collections: selected,
      admin: { gallery: false, usage: { access } },
    })
    expect(list(config, 'library')).toMatchObject({
      Component: {
        path: '@klnap/payload-storage-sanity/admin#GalleryList',
        clientProps: { gallery: false },
      },
      actions: [
        {
          path: '@klnap/payload-storage-sanity/admin#SanityUsageAction',
          serverProps: { access, projectId: 'demo' },
        },
      ],
    })
  })
})
