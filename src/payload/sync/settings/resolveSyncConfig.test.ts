import { describe, expect, test } from 'bun:test'

import { DEFAULT_SANITY_WEBHOOK_MAX_BODY_BYTES, resolveSanitySyncConfig } from '@/payload/sync'

describe('resolveSanitySyncConfig', () => {
  test('registers webhook and reconcile when sync enabled', () => {
    const resolved = resolveSanitySyncConfig({ enabled: true, webhook: { secret: 's' } }, 'media')
    expect(resolved.webhook?.secret).toBe('s')
    expect(resolved.webhook?.maxBodySizeBytes).toBe(DEFAULT_SANITY_WEBHOOK_MAX_BODY_BYTES)
    expect(resolved.reconcile?.collectionSlug).toBe('media')
  })

  test('honors sync.webhook.maxBodySizeBytes', () => {
    const resolved = resolveSanitySyncConfig(
      { enabled: true, webhook: { secret: 's', maxBodySizeBytes: 2_000_000 } },
      'media'
    )
    expect(resolved.webhook?.maxBodySizeBytes).toBe(2_000_000)
  })

  test('skips reconcile when reconcile is false', () => {
    const resolved = resolveSanitySyncConfig(
      { enabled: true, webhook: { secret: 's' }, reconcile: false },
      'media'
    )
    expect(resolved.webhook).not.toBeNull()
    expect(resolved.reconcile).toBeNull()
  })

  test('no webhook without secret', () => {
    const resolved = resolveSanitySyncConfig({ enabled: true }, 'media')
    expect(resolved.webhook).toBeNull()
    expect(resolved.reconcile).not.toBeNull()
  })
})
