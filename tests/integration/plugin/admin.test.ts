import { describe, expect, test } from 'bun:test'
import type { Config } from 'payload'

import { applyPlugin, applyPluginOptions } from '../../helpers/pluginConfig'

describe('sanityStorage admin', () => {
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
        filenameTitleFallback: true,
        savePosterWithDocument: true,
        titleInput: true,
        serveVideoSource: true,
        imageOptimization: { maxLongEdge: 3840 },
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
      optimization: { image: { maxLongEdge: 3000, quality: 91 }, video: false },
      uploadMaxSize: { byType: { image: 8_000_000 } },
    })
    expect(
      config.collections?.find(({ slug }) => slug === 'media')?.admin?.components?.edit?.Upload
    ).toMatchObject({
      clientProps: {
        imageOptimization: { maxLongEdge: 3000, quality: 91 },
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
