import { describe, expect, test } from 'bun:test'
import type { Config } from 'payload'
import { deepMergeSimple } from 'payload/shared'

import { PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE } from '@/core/i18n/constants'
import { SANITY_STORAGE_I18N_KEYS } from '@/core/i18n/keys'
import { mergeSanityStorageTranslations } from '@/core/i18n/mergeSanityStorageTranslations'
import { sanityStoragePluginTranslations } from '@/core/i18n/translations'
import { sanityStorage } from '../../src/payload/plugin'

describe('payload-storage-sanity i18n', () => {
  test('ships default English under the package namespace', () => {
    const en = sanityStoragePluginTranslations.en[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]
    expect(en.nativeProcessingBusy).toBe('The server is processing other media. Try again shortly.')
    expect(SANITY_STORAGE_I18N_KEYS.nativeProcessingBusy).toBe(
      `${PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE}:nativeProcessingBusy`
    )
  })

  test('every i18n key has a default English translation', () => {
    const en = sanityStoragePluginTranslations.en[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]
    for (const [shortKey, namespacedKey] of Object.entries(SANITY_STORAGE_I18N_KEYS)) {
      expect(String(namespacedKey)).toBe(`${PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE}:${shortKey}`)
      expect(en[shortKey as keyof typeof en]).toBeTypeOf('string')
      expect((en[shortKey as keyof typeof en] as string).length).toBeGreaterThan(0)
    }
  })

  test('host can supply a non-English locale override', () => {
    const merged = deepMergeSimple(sanityStoragePluginTranslations, {
      pl: {
        [PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]: {
          nativeProcessingBusy: 'Serwer jest zajęty',
        },
      },
    }) as typeof sanityStoragePluginTranslations & {
      pl: { [PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]: { nativeProcessingBusy: string } }
    }

    expect(merged.pl[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE].nativeProcessingBusy).toBe(
      'Serwer jest zajęty'
    )
    expect(merged.en[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE].nativeProcessingBusy).toBe(
      'The server is processing other media. Try again shortly.'
    )
  })

  test('deepMergeSimple lets host translations override plugin defaults', () => {
    const merged = deepMergeSimple(sanityStoragePluginTranslations, {
      en: {
        [PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]: {
          nativeProcessingBusy: 'Host busy message',
        },
      },
    }) as typeof sanityStoragePluginTranslations

    expect(merged.en[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE].nativeProcessingBusy).toBe(
      'Host busy message'
    )
    expect(merged.en[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE].usageType).toBe('Type')
  })

  test('mergeSanityStorageTranslations copies English namespace into supported admin locales', () => {
    const merged = mergeSanityStorageTranslations({
      fallbackLanguage: 'en',
      supportedLanguages: { en: {}, pl: {}, de: {} },
    })

    const fallback = merged?.translations?.de?.[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]
    expect(fallback?.fieldAltLocaleLabel).toBe('Alt — {{locale}}')
    expect(fallback?.nativeProcessingBusy).toBe(
      'The server is processing other media. Try again shortly.'
    )
  })

  test('defaults the admin fallback language to English when the host leaves it unset', () => {
    const merged = mergeSanityStorageTranslations(undefined)

    expect(merged?.fallbackLanguage).toBe('en')
    expect(
      merged?.translations?.en?.[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]?.fieldAltTextLabel
    ).toBe('Alt text')
  })

  test('preserves a host-configured admin fallback language', () => {
    const merged = mergeSanityStorageTranslations({
      fallbackLanguage: 'pl',
      supportedLanguages: { en: {}, pl: {} },
    })

    expect(merged?.fallbackLanguage).toBe('pl')
  })

  test('defaults the admin fallback language to English when the host leaves it unset', () => {
    const merged = mergeSanityStorageTranslations(undefined)

    expect(merged?.fallbackLanguage).toBe('en')
    expect(
      merged?.translations?.en?.[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]?.fieldAltTextLabel
    ).toBe('Alt text')
  })

  test('preserves a host-configured admin fallback language', () => {
    const merged = mergeSanityStorageTranslations({
      fallbackLanguage: 'pl',
      supportedLanguages: { en: {}, pl: {} },
    })

    expect(merged?.fallbackLanguage).toBe('pl')
  })

  test('host non-English overrides still win after locale copy', () => {
    const merged = mergeSanityStorageTranslations({
      fallbackLanguage: 'en',
      supportedLanguages: { en: {}, pl: {} },
      translations: {
        pl: {
          [PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]: {
            nativeProcessingBusy: 'Serwer jest zajęty',
          },
        },
      },
    })

    const pl = merged?.translations?.pl?.[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]
    expect(pl?.nativeProcessingBusy).toBe('Serwer jest zajęty')
    expect(pl?.fieldAltLocaleLabel).toBe('Alt — {{locale}}')
  })

  test('sanityStorage() merges plugin translations before applying host config', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    })

    const incoming = {
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
      i18n: {
        fallbackLanguage: 'en',
        supportedLanguages: { en: {}, pl: {} },
        translations: {
          en: {
            [PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]: {
              nativeProcessingBusy: 'Overridden by host',
            },
          },
        },
      },
    } as Config

    const config = plugin(incoming)
    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    const hostTranslations = config.i18n?.translations as typeof sanityStoragePluginTranslations
    expect(
      hostTranslations?.en?.[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]?.nativeProcessingBusy
    ).toBe('Overridden by host')
    expect(hostTranslations?.en?.[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]?.usageSearch).toBe(
      'Search by Type, Model, Status, Document, ID, or Field'
    )
    expect(hostTranslations?.pl?.[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]?.fieldAltLocaleLabel).toBe(
      'Alt — {{locale}}'
    )
  })
})
