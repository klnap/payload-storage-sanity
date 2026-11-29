import { isPersistedHttpUrl, isSanityCompatibleHost } from '@/sanity/cdn'

export function resolveSanityVideoUrl(value: unknown, cdnBaseUrl?: string): string | undefined {
  if (!isPersistedHttpUrl(value) || !isSanityCompatibleHost(value, { cdnBaseUrl })) return undefined

  try {
    return /\/files\//.test(new URL(value).pathname) ? value : undefined
  } catch {
    return undefined
  }
}
