import { PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE } from './constants'
import type { SANITY_STORAGE_I18N_KEYS } from './keys'
import { sanityStoragePluginTranslations } from './translations'

export type SanityStorageI18nKey =
  (typeof SANITY_STORAGE_I18N_KEYS)[keyof typeof SANITY_STORAGE_I18N_KEYS]

/** Minimal `t` surface from `req.t` or `useTranslation().t`. */
export type SanityStorageTranslateFn = (key: string, vars?: Record<string, string>) => string

export function sanityStorageTranslate(
  t: SanityStorageTranslateFn,
  key: SanityStorageI18nKey,
  vars?: Record<string, string>
): string {
  const translated = t(key, vars)
  return translated === key ? englishMediaText(key, vars) : translated
}

export function englishMediaText(key: SanityStorageI18nKey, vars?: Record<string, string>): string {
  const english = sanityStoragePluginTranslations.en[PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]
  const name = key.slice(PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE.length + 1) as keyof typeof english
  return (english[name] ?? key).replace(
    /{{(\w+)}}/g,
    (placeholder, field: string) => vars?.[field] ?? placeholder
  )
}

export function mediaRequestText(req: { t?: unknown }, key: SanityStorageI18nKey): string {
  return typeof req.t === 'function'
    ? sanityStorageTranslate(req.t as SanityStorageTranslateFn, key)
    : englishMediaText(key)
}
