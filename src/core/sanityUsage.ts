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
  | 'unavailable'

export const SANITY_USAGE_FRESH_MS = 60_000
