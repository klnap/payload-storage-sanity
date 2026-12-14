import { createHmac, timingSafeEqual } from 'node:crypto'

export type VerifySanityWebhookArgs = {
  /** Raw request bytes. Decoded text would replace invalid UTF-8 and break the signature. */
  rawBody: Uint8Array
  signatureHeader: string | null
  secret: string
  maxAgeSeconds?: number
}

export type VerifySanityWebhookResult = { valid: true } | { valid: false; reason: string }

/** Validates Sanity webhook HMAC signatures (`sanity-webhook-signature` header). */
export function verifySanityWebhookSignature({
  rawBody,
  signatureHeader,
  secret,
  maxAgeSeconds = 300,
}: VerifySanityWebhookArgs): VerifySanityWebhookResult {
  if (!signatureHeader) {
    return { valid: false, reason: 'Missing sanity-webhook-signature header' }
  }

  if (!secret) {
    return { valid: false, reason: 'Webhook secret is not configured' }
  }

  const [, timestamp, signature] =
    /^t=([1-9]\d{12}),v1=([A-Za-z0-9_-]{43})$/.exec(signatureHeader) ?? []

  if (!timestamp || !signature) {
    return { valid: false, reason: 'Malformed sanity-webhook-signature header' }
  }

  const ageSeconds = Math.abs(Date.now() - Number(timestamp)) / 1000
  if (!Number.isFinite(ageSeconds) || ageSeconds > maxAgeSeconds) {
    return { valid: false, reason: 'Webhook signature timestamp is outside the allowed window' }
  }

  const expected = createHmac('sha256', secret)
    .update(`${timestamp}.`, 'utf8')
    .update(rawBody)
    .digest('base64url')

  const valid = timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  return valid ? { valid: true } : { valid: false, reason: 'Invalid webhook signature' }
}
