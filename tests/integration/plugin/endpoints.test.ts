import { describe, expect, test } from 'bun:test'
import type { Config, PayloadRequest } from 'payload'

import { sanityStorage } from '../../../src/payload/plugin'
import { applyPluginOptions } from '../../helpers/pluginConfig'

describe('sanityStorage endpoints', () => {
  test('registers webhook and reconcile endpoints when sync is enabled', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
      sync: {
        enabled: true,
        webhook: { secret: 'secret' },
      },
    })

    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config)

    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    const paths = (config.endpoints ?? []).map((endpoint) => endpoint.path)
    expect(paths).toContain('/sanity-storage/sync/webhook')
    expect(paths).toContain('/sanity-storage/sync/reconcile')
  })

  test.each([
    { maxBodySizeBytes: 8, limit: 8 },
    { maxBodySizeBytes: undefined, limit: 256 * 1024 },
    { maxBodySizeBytes: 300_000, limit: 300_000 },
  ])(
    'enforces a $limit byte limit on the registered webhook',
    async ({ maxBodySizeBytes, limit }) => {
      const config = applyPluginOptions([{ slug: 'media', upload: true, fields: [] }], {
        sync: { enabled: true, webhook: { secret: 'secret', maxBodySizeBytes } },
      })
      const webhook = config.endpoints?.find(
        (endpoint) => endpoint.method === 'post' && endpoint.path === '/sanity-storage/sync/webhook'
      )
      if (!webhook) throw new Error('Missing webhook')

      // Unsigned bodies within the limit reach signature verification. Count UTF-8 bytes.
      const atLimit = 'é'.repeat(limit / 2)
      for (const [body, status] of [
        [atLimit, 401],
        [`${atLimit}x`, 413],
      ] as const) {
        const request = new Request('https://example.test/api/sanity-storage/sync/webhook', {
          method: 'POST',
          body,
        })
        const req = Object.assign(request, { payload: {}, t: (key: string) => key })
        const response = await webhook.handler(req as unknown as PayloadRequest)
        expect(response.status).toBe(status)
      }
    }
  )

  test('rejects configured upload collections missing from earlier plugin config', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    })

    expect(() =>
      plugin({
        secret: 'test',
        db: {} as Config['db'],
        collections: [],
      } as Config)
    ).toThrow('configured collection "media" does not exist in Payload config')
  })

  test('rejects host endpoints that shadow Sanity sync routes', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
      sync: { enabled: true, webhook: { secret: 'secret' } },
    })

    expect(() =>
      plugin({
        secret: 'test',
        db: {} as Config['db'],
        collections: [{ slug: 'media', upload: true, fields: [] }],
        endpoints: [
          {
            path: '/sanity-storage/sync/webhook',
            method: 'post',
            handler: async () => Response.json({ host: true }),
          },
        ],
      } as Config)
    ).toThrow('endpoint POST /sanity-storage/sync/webhook conflicts with a host endpoint')
  })

  test('rejects host collisions with the media usage endpoint', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
    })

    expect(() =>
      plugin({
        secret: 'test',
        db: {} as Config['db'],
        collections: [
          {
            slug: 'media',
            upload: true,
            fields: [],
          },
        ],
        endpoints: [
          {
            path: '/sanity-storage/usage/media/:id',
            method: 'get',
            handler: async () => Response.json({ host: true }),
          },
        ],
      } as Config)
    ).toThrow('endpoint GET /sanity-storage/usage/media/:id conflicts with a host endpoint')
  })

  test('does not register sync endpoints when sync is disabled', () => {
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'token',
      collections: { media: true },
      sync: {
        webhook: { secret: 'secret' },
      },
    })

    const config = plugin({
      secret: 'test',
      db: {} as Config['db'],
      collections: [{ slug: 'media', upload: true, fields: [] }],
    } as Config)

    if (config instanceof Promise) {
      throw new Error('expected sync plugin result')
    }

    const paths = (config.endpoints ?? []).map((endpoint) => endpoint.path)
    expect(paths).not.toContain('/sanity-storage/sync/webhook')
    expect(paths).not.toContain('/sanity-storage/sync/reconcile')
  })
})
