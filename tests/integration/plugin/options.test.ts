import { describe, expect, test } from 'bun:test'
import { cloudStoragePlugin } from '@payloadcms/plugin-cloud-storage'
import type { CollectionConfig, Config } from 'payload'

import { sanityStorage } from '../../../src/payload/plugin'
import { applyPluginOptions } from '../../helpers/pluginConfig'

describe('sanityStorage options', () => {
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
})
