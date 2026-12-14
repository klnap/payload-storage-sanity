import { describe, expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'

import { encodeSignatureHeader } from '@sanity/webhook'

import { verifySanityWebhookSignature } from '@/payload/sync'

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)

describe('verifySanityWebhookSignature', () => {
  test('accepts a toolkit signature', async () => {
    const body = JSON.stringify({ ids: { deleted: ['image-a'] } })
    const result = verifySanityWebhookSignature({
      rawBody: bytes(body),
      signatureHeader: await encodeSignatureHeader(body, Date.now(), 'secret'),
      secret: 'secret',
    })

    expect(result).toEqual({ valid: true })
  })

  test('rejects a signature from a different secret', async () => {
    const body = JSON.stringify({ ids: { deleted: ['image-a'] } })
    const result = verifySanityWebhookSignature({
      rawBody: bytes(body),
      signatureHeader: await encodeSignatureHeader(body, Date.now(), 'other'),
      secret: 'secret',
    })

    expect(result.valid).toBe(false)
  })

  test('rejects missing header', () => {
    const result = verifySanityWebhookSignature({
      rawBody: bytes('{}'),
      signatureHeader: null,
      secret: 'secret',
    })

    expect(result).toEqual({ valid: false, reason: 'Missing sanity-webhook-signature header' })
  })

  test.each([-301000, 301000])(
    'rejects toolkit signatures outside the window (%i ms)',
    async (offset) => {
      const body = JSON.stringify({ ids: { updated: ['image-a'] } })
      const timestamp = Date.now() + offset
      const result = verifySanityWebhookSignature({
        rawBody: bytes(body),
        signatureHeader: await encodeSignatureHeader(body, timestamp, 'secret'),
        secret: 'secret',
        maxAgeSeconds: 300,
      })

      expect(result).toEqual({
        valid: false,
        reason: 'Webhook signature timestamp is outside the allowed window',
      })
    }
  )

  test('rejects malformed signature headers', () => {
    const result = verifySanityWebhookSignature({
      rawBody: bytes('{}'),
      signatureHeader: 'not-a-valid-header',
      secret: 'secret',
    })

    expect(result).toEqual({ valid: false, reason: 'Malformed sanity-webhook-signature header' })
  })

  test('rejects when webhook secret is not configured', () => {
    const result = verifySanityWebhookSignature({
      rawBody: bytes('{}'),
      signatureHeader: 't=1,v1=abc',
      secret: '',
    })

    expect(result).toEqual({ valid: false, reason: 'Webhook secret is not configured' })
  })

  test('signature is bound to raw body bytes (JSON-equivalent payloads differ)', async () => {
    const canonical = JSON.stringify({ ids: { deleted: ['image-a'] } })
    const pretty = `{\n  "ids": { "deleted": ["image-a"] }\n}`
    expect(canonical).not.toBe(pretty)

    const headerForCanonical = await encodeSignatureHeader(canonical, Date.now(), 'secret')
    const result = verifySanityWebhookSignature({
      rawBody: bytes(pretty),
      signatureHeader: headerForCanonical,
      secret: 'secret',
    })

    expect(result).toEqual({ valid: false, reason: 'Invalid webhook signature' })
  })

  test('rejects duplicate fields, padding, truncated signatures and seconds/hex headers', async () => {
    const timestamp = Date.now()
    const header = await encodeSignatureHeader('{}', timestamp, 'secret')
    const seconds = Math.floor(timestamp / 1000)
    const hex = createHmac('sha256', 'secret').update(`${seconds}.{}`).digest('hex')
    for (const signatureHeader of [
      `${header},${header}`,
      `${header}=`,
      header.slice(0, -1),
      `t=${seconds},v1=${hex}`,
    ]) {
      expect(
        verifySanityWebhookSignature({ rawBody: bytes('{}'), signatureHeader, secret: 'secret' })
          .valid
      ).toBe(false)
    }
  })
})

describe('verifySanityWebhookSignature over invalid UTF-8', () => {
  // 0xff never occurs in UTF-8; decoding replaces it with U+FFFD, so text-based HMAC cannot match.
  const rawBytes = new Uint8Array([
    ...new TextEncoder().encode('{"ids":{"deleted":["'),
    0xff,
    ...new TextEncoder().encode('"]}}'),
  ])
  const timestamp = Date.now()

  test('accepts a signature computed over the raw bytes', () => {
    const signature = createHmac('sha256', 'secret')
      .update(`${timestamp}.`, 'utf8')
      .update(rawBytes)
      .digest('base64url')

    const result = verifySanityWebhookSignature({
      rawBody: rawBytes,
      signatureHeader: `t=${timestamp},v1=${signature}`,
      secret: 'secret',
    })

    expect(result).toEqual({ valid: true })
  })

  test('rejects a signature computed over the decoded text', () => {
    const decoded = new TextDecoder('utf-8').decode(rawBytes)
    const signature = createHmac('sha256', 'secret')
      .update(`${timestamp}.${decoded}`, 'utf8')
      .digest('base64url')

    const result = verifySanityWebhookSignature({
      rawBody: rawBytes,
      signatureHeader: `t=${timestamp},v1=${signature}`,
      secret: 'secret',
    })

    expect(result).toEqual({ valid: false, reason: 'Invalid webhook signature' })
  })
})
