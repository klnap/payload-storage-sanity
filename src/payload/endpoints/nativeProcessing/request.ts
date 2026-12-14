import type { PayloadRequest } from 'payload'

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export const subjectOf = (user: NonNullable<PayloadRequest['user']>) =>
  `${user.collection ?? ''}:${String(user.id)}`

/** Mirrors Payload's cookie CSRF rule; with no allowlist configured, only the server origin is accepted. */
export function originAllowed(req: PayloadRequest) {
  const origin = req.headers.get('origin')
  if (!origin) return true
  const { csrf, serverURL } = req.payload.config
  return csrf.length
    ? csrf.includes(origin)
    : origin === URL.parse(serverURL || req.url || '')?.origin
}

export async function requestBodyIsEmpty(
  body: ReadableStream<Uint8Array> | null | undefined,
  signal: AbortSignal
): Promise<boolean> {
  signal.throwIfAborted()
  if (!body) return true

  // Next.js can expose an empty stream for a POST without a body.
  const reader = body.getReader()
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    for (;;) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) return true
      if (value.byteLength) {
        cancel()
        return false
      }
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}
