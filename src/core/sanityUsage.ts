export const SANITY_USAGE_ACTION_IMPORT = '@klnap/payload-storage-sanity/admin#SanityUsageAction'

export const SANITY_USAGE_METRICS = ['assets', 'bandwidth'] as const
export type SanityUsageMetricId = (typeof SANITY_USAGE_METRICS)[number]
export type SanityUsageQuotaBehavior = 'hard-limit' | 'billable-overage'

export type SanityUsageQuotas = Partial<
  Record<SanityUsageMetricId, { bytes: number; behavior?: SanityUsageQuotaBehavior }>
>

export type SanityUsageMetric = {
  id: SanityUsageMetricId
  unit: 'bytes'
  quotaBehavior?: SanityUsageQuotaBehavior
  recordedAt: string | null
} & (
  | { state: 'available'; used: number; limit: number | null }
  | { state: 'missing' | 'unavailable'; used: null; limit: null }
)

export type SanityUsageSnapshot = {
  projectId: string
  periodStart: string
  periodEnd: string
  fetchedAt: string
  metrics: SanityUsageMetric[]
}

export type SanityUsageErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'sanityForbidden'
  | 'configuration'
  | 'timeout'
  | 'rateLimited'
  | 'sanityRateLimited'
  | 'unavailable'

export const SANITY_USAGE_FRESH_MS = 60_000

/** Retry-After accepts either delta-seconds or an HTTP date. */
export function sanityUsageRetryAfter(value: string | null, now = Date.now()) {
  if (!value) return undefined
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - now) / 1000)
  return Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : undefined
}
