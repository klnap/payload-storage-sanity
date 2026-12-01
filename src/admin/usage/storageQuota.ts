import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import type { SanityUsageMetric } from '@/core/sanityUsage'

export function storageQuota(
  used: number | null,
  limit: number | null,
  behavior?: SanityUsageMetric['quotaBehavior']
) {
  if (
    used == null ||
    limit == null ||
    !Number.isFinite(used) ||
    !Number.isFinite(limit) ||
    used < 0 ||
    limit <= 0
  )
    return
  const ratio = used / limit
  if (!Number.isFinite(ratio)) return
  if (ratio >= 1) {
    const warning =
      behavior === 'hard-limit'
        ? K.sanityUsageHardLimitReached
        : behavior === 'billable-overage'
          ? K.sanityUsageBillableOverage
          : K.sanityUsageLimit
    return { ratio, level: 'limit', warning }
  }
  if (ratio >= 0.8) {
    const warning =
      behavior === 'hard-limit'
        ? K.sanityUsageNearHardLimit
        : behavior === 'billable-overage'
          ? K.sanityUsageNearIncludedQuota
          : K.sanityUsageNearLimit
    return { ratio, level: 'warning', warning }
  }
  return { ratio, level: 'normal', warning: undefined }
}
