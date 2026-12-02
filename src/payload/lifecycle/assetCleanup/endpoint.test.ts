import { describe, expect, mock, test } from 'bun:test'
import { createSanityAssetCleanupEndpoint } from './endpoint'

describe('asset cleanup reconcile endpoint', () => {
  test('uses the configured sync access policy before reading cleanup work', async () => {
    const find = mock(async () => ({ docs: [], hasNextPage: false }))
    const access = mock(() => false)
    const endpoint = createSanityAssetCleanupEndpoint({
      access,
      client: {} as never,
      collectionSlugs: ['media'],
    })

    const response = await endpoint.handler({
      payload: {
        db: { packageName: '@payloadcms/db-postgres' },
        find,
      },
    } as never)

    expect(response.status).toBe(403)
    expect(access).toHaveBeenCalledTimes(1)
    expect(find).not.toHaveBeenCalled()
  })
})
