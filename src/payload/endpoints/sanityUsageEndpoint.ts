import type { Endpoint } from 'payload'
import { checkSanityUsageAccess, type SanityUsageAccess } from '@/core/config/usageAccess'
import { SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import type { SanityUsageErrorCode, SanityUsageSnapshot } from '@/core/sanityUsage'
import { SanityUsageReadError } from '@/sanity/usage/read'

const MIN_REFRESH_MS = 2000
const headers = { 'Cache-Control': 'private, no-store' }
const errorStatus: Record<SanityUsageErrorCode, number> = {
  unauthorized: 401,
  forbidden: 403,
  sanityForbidden: 403,
  configuration: 503,
  timeout: 504,
  rateLimited: 429,
  unavailable: 502,
}

function failure(code: SanityUsageErrorCode, retryAfter?: number) {
  return Response.json(
    { code },
    {
      status: errorStatus[code],
      headers:
        retryAfter !== undefined ? { ...headers, 'Retry-After': String(retryAfter) } : headers,
    }
  )
}

export function createSanityUsageEndpoint(
  access: SanityUsageAccess,
  read: (signal: AbortSignal) => Promise<SanityUsageSnapshot>
): Endpoint {
  let pending:
    | { controller: AbortController; result: Promise<SanityUsageSnapshot>; waiters: number }
    | undefined
  let nextRequestAt = 0

  return {
    method: 'get',
    path: SANITY_STORAGE_PATHS.usage,
    handler: async (req) => {
      const permission = await checkSanityUsageAccess(req, access)
      if (permission !== 'allowed') return failure(permission)
      if (new URL(req.url ?? 'http://localhost').searchParams.get('check') === 'access') {
        return new Response(null, { status: 204, headers })
      }

      if (req.signal?.aborted) return new Response(null, { status: 499, headers })
      if (!pending) {
        const now = Date.now()
        if (now < nextRequestAt)
          return failure('rateLimited', Math.ceil((nextRequestAt - now) / 1000))
        nextRequestAt = now + MIN_REFRESH_MS
        const controller = new AbortController()
        const result = Promise.resolve()
          .then(() => read(controller.signal))
          .finally(() => {
            if (pending?.controller === controller) pending = undefined
          })
        pending = { controller, result, waiters: 0 }
      }

      const request = pending
      request.waiters++
      let cancel: () => void = () => {}
      try {
        const cancelled = new Promise<null>((resolve) => {
          cancel = () => resolve(null)
          req.signal?.addEventListener('abort', cancel, { once: true })
          if (req.signal?.aborted) cancel()
        })
        const data = await Promise.race([request.result, cancelled])
        if (!data || req.signal?.aborted) return new Response(null, { status: 499, headers })
        return Response.json(data, { headers })
      } catch (error) {
        const code = error instanceof SanityUsageReadError ? error.code : 'unavailable'
        if (code === 'timeout' || code === 'unavailable') {
          req.payload.logger.warn({ code, msg: 'Sanity Usage request failed' })
        }
        const retryAfter = error instanceof SanityUsageReadError ? error.retryAfter : undefined
        if (code === 'rateLimited' && retryAfter !== undefined) {
          nextRequestAt = Math.max(nextRequestAt, Date.now() + retryAfter * 1000)
        }
        return failure(code, retryAfter)
      } finally {
        req.signal?.removeEventListener('abort', cancel)
        request.waiters--
        if (request.waiters === 0 && pending === request) {
          pending = undefined
          request.controller.abort()
        }
      }
    },
  }
}
