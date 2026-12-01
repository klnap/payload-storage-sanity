import type { PayloadRequest } from 'payload'

export function isDraftUpdate(status: unknown, req: PayloadRequest): boolean {
  if (status === 'draft') return true
  if (status === null || typeof status !== 'object' || Array.isArray(status)) return false

  const statuses = status as Record<string, unknown>
  const localization = req.payload.config?.localization
  const locale = req.locale ?? (localization ? localization.defaultLocale : undefined)
  if (locale && locale !== 'all' && Object.hasOwn(statuses, locale)) {
    return statuses[locale] === 'draft'
  }
  // Without a resolved locale, avoid promoting a draft during an internal write.
  return Object.values(statuses).includes('draft')
}
