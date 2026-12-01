export const SANITY_USAGE_METRICS = {
  assets: 'unreported',
  bandwidth: 'unreported',
  apirequests: 'count',
  apicdnrequests: 'count',
  documents: 'count',
} as const

export type SanityUsageMetric = {
  id: keyof typeof SANITY_USAGE_METRICS
  unit: 'bytes' | (typeof SANITY_USAGE_METRICS)[keyof typeof SANITY_USAGE_METRICS]
  quotaBehavior?: 'hard-limit' | 'billable-overage'
  recordedAt: string | null
} & (
  | { state: 'available'; used: number; limit: number | null }
  | { state: 'missing' | 'unavailable'; used: null; limit: null }
)

export type SanityUsageSnapshot = {
  projectId: string
  projectName: string | null
  projectStatus: 'active' | 'blocked' | 'disabled' | null
  projectDetailsUnavailable: boolean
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
