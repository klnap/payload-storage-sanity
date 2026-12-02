import { describe, expect, test } from 'bun:test'
import type { CollectionConfig } from 'payload'
import { resolveSanityStorageMode } from '@/core/config'
import { createSanityClient } from '@/sanity/client'
import { applySanityStorageToAssetCollection } from './index.ts'

describe('applySanityStorageToAssetCollection', () => {
  const client = createSanityClient({
    projectId: 'demo',
    dataset: 'production',
    token: 'token',
  })

  const baseCtx = {
    options: {
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true as const },
    },
    collections: { media: true as const },
    configuredMediaSlugs: new Set(['media']),
    registerEndpoint: () => undefined,
    localizationLocales: [],
    videoOptimization: false,
    pluginAdmin: undefined,
    pluginUploadMaxSize: undefined,
    dedupeUploads: false,
    preventDeleteWhenReferenced: true,
    cloudStorageEnabled: true,
    storageMode: resolveSanityStorageMode({ mode: 'full' }),
    client,
    cdnBaseUrl: undefined,
  }

  test('returns collection unchanged when slug is not configured', () => {
    const collection: CollectionConfig = { slug: 'pages', fields: [] }
    const result = applySanityStorageToAssetCollection(collection, baseCtx)
    expect(result).toBe(collection)
  })

  test('uses a plain alt field when Payload localization is not configured', () => {
    const result = applySanityStorageToAssetCollection(
      { slug: 'media', upload: true, fields: [] },
      baseCtx
    )

    const tabs = result.fields?.find((field) => field.type === 'tabs')
    if (tabs?.type !== 'tabs') throw new Error('Expected media tabs')
    const alt = tabs.tabs[0]?.fields.find((field) => 'name' in field && field.name === 'alt')

    expect(alt).toMatchObject({ name: 'alt', type: 'text' })
    expect(alt).not.toHaveProperty('fields')
  })

  test('guards local deletion without registering remote asset cleanup', () => {
    const collection: CollectionConfig = { slug: 'media', upload: true, fields: [] }
    const result = applySanityStorageToAssetCollection(collection, baseCtx)
    expect(result.hooks?.afterDelete).toBeUndefined()
    expect(result.hooks?.beforeDelete ?? []).toHaveLength(1)
  })

  test.each(['full', 'fields-only', 'off'] as const)(
    'does not register remote cleanup in %s mode',
    (mode) => {
      const storageMode = resolveSanityStorageMode({ mode })
      const result = applySanityStorageToAssetCollection(
        { slug: 'media', upload: true, fields: [] },
        {
          ...baseCtx,
          cloudStorageEnabled: storageMode.cloudStorageEnabled,
          storageMode,
        }
      )

      expect(result.hooks?.afterDelete).toBeUndefined()
      expect(result.hooks?.beforeDelete ?? []).toHaveLength(1)
    }
  )

  test('preserves host beforeChange hooks in the composed chain', () => {
    const hostHook = () => undefined
    const collection: CollectionConfig = {
      slug: 'media',
      upload: true,
      fields: [],
      hooks: { beforeChange: [hostHook] },
    }
    const result = applySanityStorageToAssetCollection(collection, baseCtx)
    const beforeChange = result.hooks?.beforeChange ?? []
    expect(beforeChange).toContain(hostHook)
    expect(beforeChange.length).toBeGreaterThan(1)
  })

  test('injects localized text groups using the configured Payload locales', () => {
    const result = applySanityStorageToAssetCollection(
      { slug: 'media', upload: true, fields: [] },
      {
        ...baseCtx,
        collections: {
          media: { localizedFields: [{ name: 'caption', label: 'Caption' }] },
        },
        localizationLocales: [
          { code: 'en', label: 'English' },
          { code: 'pl', label: 'Polish' },
        ],
      }
    )

    const tabs = result.fields?.find((field) => field.type === 'tabs')
    if (tabs?.type !== 'tabs') throw new Error('Expected media tabs')
    const caption = tabs.tabs[0]?.fields.find(
      (field) => 'name' in field && field.name === 'caption'
    )
    expect(caption).toMatchObject({
      name: 'caption',
      type: 'group',
      fields: [
        { name: 'en', type: 'text' },
        { name: 'pl', type: 'text' },
      ],
    })
  })

  test('requires Payload localization when localized fields are configured', () => {
    expect(() =>
      applySanityStorageToAssetCollection(
        { slug: 'media', upload: true, fields: [] },
        {
          ...baseCtx,
          collections: { media: { localizedFields: [{ name: 'caption', label: 'Caption' }] } },
        }
      )
    ).toThrow(/localizedFields requires Payload localization/)
  })

  test('rejects localized fields that collide with existing fields', () => {
    expect(() =>
      applySanityStorageToAssetCollection(
        {
          slug: 'media',
          upload: true,
          fields: [{ type: 'row', fields: [{ name: 'caption', type: 'text' }] }],
        },
        {
          ...baseCtx,
          collections: { media: { localizedFields: [{ name: 'caption', label: 'Caption' }] } },
          localizationLocales: [{ code: 'en', label: 'English' }],
        }
      )
    ).toThrow(/localizedFields field "caption" conflicts/)
  })
})
