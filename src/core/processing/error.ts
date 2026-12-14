import type { SanityStorageI18nKey } from '@/core/i18n'
import { englishMediaText } from '@/core/i18n/translate'

type MessageVars = Record<string, string>

export class MediaError extends Error {
  constructor(
    readonly key: SanityStorageI18nKey,
    readonly vars?: MessageVars,
    message = englishMediaText(key, vars)
  ) {
    super(message)
  }
}

export function isMediaCancellation(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

export function mediaErrorText(
  translate: (key: SanityStorageI18nKey, vars?: MessageVars) => string,
  error: unknown,
  fallback: SanityStorageI18nKey
): string {
  return error instanceof MediaError ? translate(error.key, error.vars) : translate(fallback)
}
