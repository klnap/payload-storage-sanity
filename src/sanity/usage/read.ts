import type { SanityClient } from '@sanity/client'
import type { SanityStoragePluginOptions } from '@/core/config'
import type { JsonValue } from '@/core/contracts'
import {
  SANITY_USAGE_METRICS,
  type SanityUsageErrorCode,
  type SanityUsageQuotas,
} from '@/core/sanityUsage'
import { normalizeSanityUsage } from './normalize'

const TIMEOUT_MS = 6000

export class SanityUsageReadError extends Error {
  constructor(
    readonly code: SanityUsageErrorCode,
    readonly retryAfter?: number
  ) {
    super(code)
  }
}

function providerError(error: unknown, timeout: AbortSignal) {
  if (timeout.aborted) return new SanityUsageReadError('timeout')
  const status =
    error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined
  if (status === 401 || status === 403) return new SanityUsageReadError('sanityForbidden')
  if (status === 400) return new SanityUsageReadError('configuration')
  if (status === 429) {
    // Sanity's optional Retry-After header may be seconds or an HTTP date.
    const response =
      'response' in (error as object)
        ? (error as { response?: { headers?: Record<string, unknown> } }).response
        : undefined
    const raw = response?.headers?.['retry-after']
    const seconds =
      typeof raw === 'string'
        ? /^\d+$/.test(raw)
          ? Number(raw)
          : Math.ceil((Date.parse(raw) - Date.now()) / 1000)
        : NaN
    return new SanityUsageReadError(
      'rateLimited',
      Number.isFinite(seconds) ? Math.min(3600, Math.max(1, seconds)) : undefined
    )
  }
  if (status === 408 || status === 504) return new SanityUsageReadError('timeout')
  return new SanityUsageReadError('unavailable')
}

export function createSanityUsageReader(
  client: SanityClient,
  projectId: string,
  options?: NonNullable<SanityStoragePluginOptions['admin']>['usage']
) {
  const { plan, quotas: overrides } = options && typeof options === 'object' ? options : {}
  const quotas: SanityUsageQuotas = { ...overrides }
  if (plan === 'free' || plan === 'growth') {
    // Published base quotas: https://www.sanity.io/pricing
    const included = {
      bytes: 100_000_000_000,
      behavior: plan === 'free' ? 'hard-limit' : 'billable-overage',
    } as const
    quotas.assets ??= included
    quotas.bandwidth ??= included
  }
  // Use the same token and configured fetch, with the version and global host required by Usage API.
  const management = client.withConfig({
    apiVersion: '2026-09-01',
    useProjectHostname: false,
    useCdn: false,
  })
  const id = encodeURIComponent(projectId)
  return async (signal: AbortSignal) => {
    if (!client.config().token?.trim()) throw new SanityUsageReadError('configuration')

    const requestedDate = new Date()
    const deadline = AbortSignal.timeout(TIMEOUT_MS)
    const request = {
      signal: AbortSignal.any([signal, deadline]),
      timeout: TIMEOUT_MS + 250,
      maxRetries: 0,
      maxRedirects: 0,
      useGlobalApi: true,
    }
    try {
      const snapshot = await management.request<JsonValue>({
        ...request,
        url: `/usage/project/${id}/snapshot`,
        query: {
          period: 'month',
          date: requestedDate.toISOString().slice(0, 10),
          metrics: SANITY_USAGE_METRICS.join(','),
        },
      })
      return normalizeSanityUsage(snapshot, projectId, requestedDate, new Date(), quotas)
    } catch (error) {
      throw providerError(error, deadline)
    }
  }
}
