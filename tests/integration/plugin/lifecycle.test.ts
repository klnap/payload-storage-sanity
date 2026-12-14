import { describe, expect, test } from 'bun:test'
import type { Config } from 'payload'

import { sanityStorage } from '../../../src/payload/plugin'
import { enTestT } from '../../helpers/enTestT'
import { applyPlugin, applyPluginOptions } from '../../helpers/pluginConfig'

describe('sanityStorage lifecycle', () => {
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
})
