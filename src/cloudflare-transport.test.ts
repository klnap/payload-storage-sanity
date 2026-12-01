import { describe, expect, test } from 'bun:test'
import { cloudflareTransport } from './cloudflare-transport'

describe('cloudflareTransport', () => {
  test('configures the versioned transport with the default size limit', () => {
    expect(
      cloudflareTransport({
        secret: 'a test secret with at least thirty-two bytes',
        workerUrl: 'https://uploads.example.test',
      })
    ).toEqual({
      endpoint: 'https://uploads.example.test/sanity-storage/upload',
      maxSizeBytes: 50 * 1024 * 1024,
      protocolVersion: 2,
      secret: 'a test secret with at least thirty-two bytes',
    })
  })

  test('accepts an explicit transport size limit', () => {
    expect(
      cloudflareTransport({
        maxSizeBytes: 8_000,
        secret: 'a test secret with at least thirty-two bytes',
        workerUrl: 'https://uploads.example.test',
      }).maxSizeBytes
    ).toBe(8_000)
  })

  test('allows loopback HTTP but rejects unsafe or missing URLs without echoing them', () => {
    const secret = 'a test secret with at least thirty-two bytes'
    expect(cloudflareTransport({ workerUrl: 'http://127.0.0.1:8787', secret }).endpoint).toBe(
      'http://127.0.0.1:8787/sanity-storage/upload'
    )
    for (const workerUrl of ['', 'http://remote.example', 'https://user:password@example.com']) {
      expect(() => cloudflareTransport({ workerUrl, secret })).toThrow('SANITY_UPLOAD_WORKER_URL')
    }
    expect(() => cloudflareTransport({ workerUrl: 'https://example.com', secret: '' })).toThrow(
      'SANITY_UPLOAD_SECRET'
    )
    expect(() =>
      cloudflareTransport({
        workerUrl: 'https://example.com',
        secret,
        maxSizeBytes: Infinity,
      })
    ).toThrow('maxSizeBytes')
  })

  test('caps the configured ceiling at the platform HTTP body limit', () => {
    const options = {
      workerUrl: 'https://worker.example.com',
      secret: 'a test secret with at least thirty-two bytes',
    }
    expect(cloudflareTransport({ ...options, maxSizeBytes: 100_000_000 }).maxSizeBytes).toBe(
      100_000_000
    )
    expect(() => cloudflareTransport({ ...options, maxSizeBytes: 100_000_001 })).toThrow(
      'maxSizeBytes'
    )
  })
})
