import { asJsonObject, type JsonValue } from '@/core/contracts'
import {
  SANITY_USAGE_METRICS,
  type SanityUsageMetric,
  type SanityUsageQuotas,
  type SanityUsageSnapshot,
} from '@/core/sanityUsage'

export function normalizeSanityUsage(
  payload: JsonValue,
  projectId: string,
  requestedDate: Date,
  fetchedAt: Date,
  quotas?: SanityUsageQuotas
): SanityUsageSnapshot {
  const snapshot = asJsonObject(payload)
  const usage = asJsonObject(snapshot?.usage)
  const timestamps = asJsonObject(snapshot?.timestamps)
  if (snapshot?.resourceType !== 'project' || snapshot.resourceId !== projectId || !usage) {
    throw new Error('Invalid project usage snapshot')
  }

  const metrics = SANITY_USAGE_METRICS.map((id): SanityUsageMetric => {
    const value = usage[id]
    const rawTime = timestamps?.[id]
    const time =
      typeof rawTime === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(rawTime) ? Date.parse(rawTime) : NaN
    const recordedAt = Number.isFinite(time) ? new Date(time).toISOString() : null

    // The byte scale for these two metrics was verified against Sanity Manage.
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      const quota = quotas?.[id]
      const hasLimit = quota && Number.isSafeInteger(quota.bytes) && quota.bytes > 0
      return {
        id,
        unit: 'bytes',
        state: 'available',
        used: value,
        limit: hasLimit ? quota.bytes : null,
        ...(hasLimit && quota.behavior && { quotaBehavior: quota.behavior }),
        recordedAt,
      }
    }
    return {
      id,
      unit: 'bytes',
      state:
        value === null || (value === undefined && rawTime === null) ? 'missing' : 'unavailable',
      used: null,
      limit: null,
      recordedAt: null,
    }
  })
  const year = requestedDate.getUTCFullYear()
  const month = requestedDate.getUTCMonth()
  return {
    projectId,
    periodStart: new Date(Date.UTC(year, month, 1)).toISOString(),
    periodEnd: new Date(Date.UTC(year, month + 1, 1)).toISOString(),
    fetchedAt: fetchedAt.toISOString(),
    metrics,
  }
}
