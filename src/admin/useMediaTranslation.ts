'use client'

import { useTranslation } from '@payloadcms/ui'
import { useCallback } from 'react'
import {
  type SanityStorageI18nKey,
  type SanityStorageTranslateFn,
  sanityStorageTranslate,
} from '@/core/i18n'

export function useMediaTranslation() {
  const { t } = useTranslation()
  return useCallback(
    (key: SanityStorageI18nKey, vars?: Record<string, string>) =>
      sanityStorageTranslate(t as SanityStorageTranslateFn, key, vars),
    [t]
  )
}
