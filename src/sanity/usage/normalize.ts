import { asJsonObject, type JsonValue } from '@/core/contracts'
import {
  SANITY_USAGE_METRICS,
  type SanityUsageMetric,
  type SanityUsageSnapshot,
} from '@/core/sanityUsage'

export function normalizeSanityUsage(
  payload: JsonValue,
  projectPayload: JsonValue,
  projectId: string,
  requestedDate: Date,
  fetchedAt: Date
): SanityUsageSnapshot {
  const snapshot = asJsonObject(payload)
  const usage = asJsonObject(snapshot?.usage)
  const timestamps = asJsonObject(snapshot?.timestamps)
  if (snapshot?.resourceType !== 'project' || snapshot.resourceId !== projectId || !usage) {
    throw new Error('Invalid project usage snapshot')
  }

  const metrics = (Object.keys(SANITY_USAGE_METRICS) as SanityUsageMetric['id'][]).map(
    (id): SanityUsageMetric => {
      const value = usage[id]
      const rawTime = timestamps?.[id]
      const time =
        typeof rawTime === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(rawTime)
          ? Date.parse(rawTime)
          : NaN
      const recordedAt = Number.isFinite(time) ? new Date(time).toISOString() : null
      const unit = SANITY_USAGE_METRICS[id]

      // The public snapshot contract returns usage and timestamps. It has no quota fields.
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        return { id, unit, state: 'available', used: value, limit: null, recordedAt }
      }
      return {
        id,
        unit,
        state:
          value === null || (value === undefined && rawTime === null) ? 'missing' : 'unavailable',
        used: null,
        limit: null,
        recordedAt: null,
      }
    }
  )
  const projectResponse = asJsonObject(projectPayload)
  const project = projectResponse?.id === projectId ? projectResponse : null
  const year = requestedDate.getUTCFullYear()
  const month = requestedDate.getUTCMonth()
  return {
    projectId,
    projectName:
      typeof project?.displayName === 'string' && project.displayName.trim()
        ? project.displayName
        : null,
    projectStatus:
      project?.isBlocked === true
        ? 'blocked'
        : project?.isDisabled === true || project?.isDisabledByUser === true
          ? 'disabled'
          : project?.isBlocked === false &&
              project.isDisabled === false &&
              project.isDisabledByUser === false
            ? 'active'
            : null,
    projectDetailsUnavailable: !project,
    periodStart: new Date(Date.UTC(year, month, 1)).toISOString(),
    periodEnd: new Date(Date.UTC(year, month + 1, 1)).toISOString(),
    fetchedAt: fetchedAt.toISOString(),
    metrics,
  }
}
