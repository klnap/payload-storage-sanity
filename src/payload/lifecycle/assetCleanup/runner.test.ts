import { describe, expect, mock, test } from 'bun:test'
import type { SanityClient } from '@sanity/client'
import type { Payload } from 'payload'
import { SANITY_ASSET_CLEANUP_COLLECTION } from './collection'
import { resolveSanityAssetIdentity } from './identity'
import {
  installSanityAssetCleanup,
  retrySanityAssetCleanup,
  scheduleSanityAssetCleanup,
} from './runner'

const projectId = 'project123'
const dataset = 'production'
const assetId = `image-${'a'.repeat(40)}-100x100-jpg`
const url = `https://cdn.sanity.io/images/${projectId}/${dataset}/example.jpg`
const key = resolveSanityAssetIdentity({ _id: assetId, url }, projectId, dataset)!.assetKey

function makePayload({
  currentReference = false,
  historicalReference = false,
  moreCleanupRecords = false,
  idleTimeoutMs = 0,
  transactionTimeoutMs = 0,
  transactionAgeMs = 0,
}: {
  currentReference?: boolean
  historicalReference?: boolean
  moreCleanupRecords?: boolean
  idleTimeoutMs?: number
  transactionTimeoutMs?: number
  transactionAgeMs?: number
} = {}) {
  const task = {
    id: 1,
    assetKey: key,
    projectId,
    dataset,
    assetId,
    transactionId: 'original-transaction',
    status: 'pending',
    attempts: 0,
  }
  const deletedTaskIds: Array<string | number> = []
  const updates: Array<Record<string, unknown>> = []
  let cleanupReadError: Error | undefined
  const sessions: Record<
    string,
    { db: { execute: (query: string) => Promise<{ rows: unknown[] }> } }
  > = {}
  sessions['original-transaction'] = {
    db: {
      execute: async (query) => ({
        rows:
          query === 'show transaction_isolation'
            ? [{ transaction_isolation: 'read committed' }]
            : query.includes('pg_settings')
              ? [
                  {
                    idle_timeout_ms: idleTimeoutMs,
                    transaction_timeout_ms: transactionTimeoutMs,
                    transaction_age_ms: transactionAgeMs,
                  },
                ]
              : [{ locked: true }],
      }),
    },
  }
  let tx = 0
  const db = {
    packageName: '@payloadcms/db-postgres',
    sessions,
    beginTransaction: async () => {
      const id = `cleanup-${++tx}`
      sessions[id] = {
        db: {
          execute: async (query) => ({
            rows: query.includes('show transaction_isolation')
              ? [{ transaction_isolation: 'read committed' }]
              : query.includes('pg_settings')
                ? [
                    {
                      idle_timeout_ms: idleTimeoutMs,
                      transaction_timeout_ms: transactionTimeoutMs,
                      transaction_age_ms: transactionAgeMs,
                    },
                  ]
                : [{ locked: true }],
          }),
        },
      }
      return id
    },
    commitTransaction: async (id: string) => {
      delete sessions[id]
    },
    rollbackTransaction: async (id: string) => {
      delete sessions[id]
    },
  }
  const payload = {
    db,
    config: { collections: [{ slug: 'media', versions: true }] },
    logger: { error: mock(() => undefined), warn: mock(() => undefined) },
    find: mock(async (args: { collection: string; where?: unknown }) => {
      if (args.collection === SANITY_ASSET_CLEANUP_COLLECTION) {
        if (cleanupReadError) throw cleanupReadError
        return {
          docs: deletedTaskIds.includes(task.id) ? [] : [task],
          hasNextPage: moreCleanupRecords,
        }
      }
      return {
        docs: currentReference ? [{ id: 'media-2' }] : [],
        hasNextPage: false,
      }
    }),
    findVersions: mock(async () => ({ docs: historicalReference ? [{ id: 'version-1' }] : [] })),
    update: mock(async (args: { data: Record<string, unknown> }) => {
      updates.push(args.data)
      Object.assign(task, args.data)
      return task
    }),
    delete: mock(async (args: { id: string | number }) => {
      deletedTaskIds.push(args.id)
      return task
    }),
  }
  return {
    payload: payload as unknown as Payload,
    deletedTaskIds,
    setCleanupReadError: (error: Error) => {
      cleanupReadError = error
    },
    updates,
  }
}

function makeClient({
  sanityReferences = 0,
  referenceError,
  missing = false,
  deleteError,
  clientProjectId = projectId,
  clientDataset = dataset,
}: {
  sanityReferences?: number
  referenceError?: Error
  missing?: boolean
  deleteError?: Error
  clientProjectId?: string
  clientDataset?: string
} = {}) {
  const client = {
    config: () => ({ projectId: clientProjectId, dataset: clientDataset }),
    withConfig: () => client,
    fetch: mock(async () => {
      if (referenceError) throw referenceError
      return sanityReferences
    }),
    getDocument: mock(async () =>
      missing
        ? null
        : {
            _id: assetId,
            _type: 'sanity.imageAsset',
            _rev: 'rev-1',
            sha1hash: 'a'.repeat(40),
            url,
          }
    ),
    request: mock(async (options: { body: { transactionId: string } }) => {
      if (deleteError) throw deleteError
      return {
        transactionId: options.body.transactionId,
        results: [{ id: assetId, operation: 'delete' }],
      }
    }),
    delete: mock(async () => {
      if (deleteError) throw deleteError
      return { transactionId: 'sanity' }
    }),
  }
  return client as unknown as SanityClient & typeof client
}

async function queueCleanup(payload: Payload) {
  await scheduleSanityAssetCleanup(
    payload,
    { payload, transactionID: 'original-transaction' } as never,
    {
      projectId,
      dataset,
      assetId,
      assetKey: key,
    }
  )
}

describe('Sanity asset cleanup lifecycle', () => {
  test('uses the complete Sanity identity and refuses a mismatched CDN scope', () => {
    expect(resolveSanityAssetIdentity({ _id: assetId, url }, projectId, dataset)).toMatchObject({
      projectId,
      dataset,
      assetId,
    })
    expect(
      resolveSanityAssetIdentity({ _id: assetId, url }, projectId, 'another-dataset')
    ).toBeNull()
    expect(
      resolveSanityAssetIdentity(
        { _id: assetId, url: `https://evil.example/${projectId}/${dataset}/example.jpg` },
        projectId,
        dataset
      )
    ).toBeNull()
    expect(
      resolveSanityAssetIdentity(
        { _id: assetId, sha1hash: 'b'.repeat(40), url },
        projectId,
        dataset
      )
    ).toBeNull()
    expect(
      resolveSanityAssetIdentity(
        {
          _id: assetId,
          url: `https://cdn.sanity.io/files/${projectId}/another-dataset/example.mp4`,
        },
        projectId,
        dataset
      )
    ).toBeNull()
  })

  test('retains an asset shared by a current media row', async () => {
    const { payload, deletedTaskIds } = makePayload({ currentReference: true })
    const client = makeClient()
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.retained).toBe(1)
    expect(client.delete).not.toHaveBeenCalled()
    expect(deletedTaskIds).toHaveLength(0)
  })

  test('retains assets needed by historical media versions', async () => {
    const { payload } = makePayload({ historicalReference: true })
    const client = makeClient()
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.retained).toBe(1)
    expect(client.delete).not.toHaveBeenCalled()
  })

  test('retains assets referenced by Sanity documents', async () => {
    const { payload } = makePayload()
    const client = makeClient({ sanityReferences: 1 })
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.retained).toBe(1)
    expect(client.delete).not.toHaveBeenCalled()
  })

  test('fails closed and preserves the retry candidate when Sanity reference discovery fails', async () => {
    const { payload, deletedTaskIds, updates } = makePayload()
    const client = makeClient({ referenceError: new Error('query unavailable') })
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.failed).toBe(1)
    expect(client.delete).not.toHaveBeenCalled()
    expect(deletedTaskIds).toHaveLength(0)
    expect(updates).toHaveLength(0)
  })

  test('fails closed when PostgreSQL could release the asset lock during a Sanity request', async () => {
    const { payload, deletedTaskIds, updates } = makePayload({ idleTimeoutMs: 10_000 })
    const client = makeClient()
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.failed).toBe(1)
    expect(client.getDocument).not.toHaveBeenCalled()
    expect(client.delete).not.toHaveBeenCalled()
    expect(deletedTaskIds).toHaveLength(0)
    expect(updates).toHaveLength(0)
  })

  test('fails closed when transaction_timeout can expire during the cleanup deadline', async () => {
    const { payload, updates } = makePayload({
      transactionTimeoutMs: 60_000,
      transactionAgeMs: 15_000,
    })
    const client = makeClient()
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.failed).toBe(1)
    expect(client.getDocument).not.toHaveBeenCalled()
    expect(client.delete).not.toHaveBeenCalled()
    expect(updates).toHaveLength(0)
  })

  test('retains a candidate when the configured Sanity project or dataset changed', async () => {
    const { payload, deletedTaskIds, updates } = makePayload()
    const client = makeClient({ clientDataset: 'new-dataset' })
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.retained).toBe(1)
    expect(client.getDocument).not.toHaveBeenCalled()
    expect(client.delete).not.toHaveBeenCalled()
    expect(deletedTaskIds).toHaveLength(0)
    expect(updates.at(-1)).toMatchObject({ status: 'retained' })
  })

  test('retains a live Sanity document whose type or hash does not match the candidate', async () => {
    const { payload, deletedTaskIds, updates } = makePayload()
    const client = makeClient()
    client.getDocument = mock(async () => ({
      _id: assetId,
      _type: 'sanity.fileAsset',
      sha1hash: 'b'.repeat(40),
      url,
    })) as typeof client.getDocument
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.retained).toBe(1)
    expect(client.delete).not.toHaveBeenCalled()
    expect(deletedTaskIds).toHaveLength(0)
    expect(updates.at(-1)).toMatchObject({ status: 'retained' })
  })

  test('deletes an unreferenced asset and then removes its durable task', async () => {
    const { payload, deletedTaskIds, updates } = makePayload()
    const client = makeClient()
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.deleted).toBe(1)
    expect(client.request.mock.calls[0]?.[0]).toMatchObject({
      url: `/data/mutate/${dataset}`,
      method: 'POST',
      query: { returnIds: 'true' },
      body: {
        transactionId: updates[0]?.transactionId,
        mutations: [{ delete: { id: assetId, ifRevisionID: 'rev-1' } }],
      },
      maxRetries: 0,
    })
    expect(updates[0]?.transactionId).toMatch(/^[a-f0-9-]{36}$/)
    expect(deletedTaskIds).toEqual([1])
  })

  test('keeps the durable block when Sanity acknowledges a different transaction', async () => {
    const { payload, deletedTaskIds, updates } = makePayload()
    const client = makeClient()
    client.request = mock(async () => ({
      transactionId: 'unrelated-mutation',
      results: [{ id: assetId, operation: 'delete' }],
    })) as typeof client.request

    const result = await retrySanityAssetCleanup({ payload, client, collectionSlugs: ['media'] })
    expect(result.failed).toBe(1)
    expect(deletedTaskIds).toHaveLength(0)
    expect(updates.at(-1)).toMatchObject({
      lastError: expect.stringContaining('outcome is unresolved'),
      transactionId: expect.not.stringContaining('unrelated-mutation'),
    })
  })

  test('keeps a durable retry record when Sanity deletion fails', async () => {
    const { payload, deletedTaskIds, updates } = makePayload()
    const client = makeClient({
      deleteError: Object.assign(new Error('rate limited'), { statusCode: 429 }),
    })
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.failed).toBe(1)
    expect(deletedTaskIds).toHaveLength(0)
    expect(updates.at(-1)).toMatchObject({
      status: 'pending',
      lastError: expect.stringContaining('Sanity rejected the deletion'),
    })
  })

  test('retains the cleanup record when Sanity reports a raced reference conflict', async () => {
    const { payload, deletedTaskIds, updates } = makePayload()
    const conflict = Object.assign(new Error('referenced'), {
      statusCode: 409,
      details: {
        type: 'mutationError',
        items: [
          {
            error: {
              description: 'Document cannot be deleted as there are references to it from post-1',
            },
          },
        ],
      },
    })
    const client = makeClient({ deleteError: conflict })
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.retained).toBe(1)
    expect(result.failed).toBe(0)
    expect(deletedTaskIds).toHaveLength(0)
    expect(updates.at(-1)).toMatchObject({ status: 'retained' })
  })

  test.each(['revision mismatch', 'duplicate transaction ID'])(
    'preserves the unresolved fence for an unclassified 409: %s',
    async (description) => {
      const { payload, deletedTaskIds, updates } = makePayload()
      const conflict = Object.assign(new Error(description), {
        statusCode: 409,
        details: { type: 'mutationError', description },
      })
      const client = makeClient({ deleteError: conflict })
      const result = await retrySanityAssetCleanup({
        payload,
        client,
        collectionSlugs: ['media'],
        transactionId: 'original-transaction',
      })
      expect(result.failed).toBe(1)
      expect(result.retained).toBe(0)
      expect(deletedTaskIds).toHaveLength(0)
      expect(updates.at(-1)).toMatchObject({
        attempts: 1,
        lastError: expect.stringContaining('outcome is unresolved'),
      })
    }
  )

  test('treats an already missing Sanity asset as an idempotent success', async () => {
    const { payload, deletedTaskIds } = makePayload()
    const client = makeClient({ missing: true })
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.deleted).toBe(1)
    expect(client.request).not.toHaveBeenCalled()
    expect(deletedTaskIds).toEqual([1])
  })

  test('reports additional work after a bounded cleanup batch', async () => {
    const { payload } = makePayload({ moreCleanupRecords: true })
    const result = await retrySanityAssetCleanup({
      payload,
      client: makeClient(),
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
      limit: 1,
    })
    expect(result).toMatchObject({ attempted: 1, deleted: 1, remaining: true })
  })

  test('reports unresolved deletions as remaining without retrying them', async () => {
    const { payload } = makePayload()
    const unresolvedRecord = {
      id: 2,
      assetKey: key,
      projectId,
      dataset,
      assetId,
      transactionId: 'sanity-delete-transaction',
      status: 'pending',
      attempts: 1,
      lastError: 'Sanity deletion outcome is unresolved; asset reuse is blocked.',
    }
    const find = mock(async (args: { collection: string; where?: unknown }) => {
      if (args.collection !== SANITY_ASSET_CLEANUP_COLLECTION) {
        return { docs: [], hasNextPage: false }
      }
      const where = JSON.stringify(args.where)
      return where.includes('not_equals')
        ? { docs: [], hasNextPage: false }
        : { docs: [unresolvedRecord], hasNextPage: false }
    })
    ;(payload as unknown as { find: typeof find }).find = find
    const client = makeClient()

    const result = await retrySanityAssetCleanup({ payload, client, collectionSlugs: ['media'] })

    expect(result).toMatchObject({ attempted: 0, failed: 0, remaining: true })
    expect(client.getDocument).not.toHaveBeenCalled()
    expect(client.request).not.toHaveBeenCalled()
  })

  test('runs Sanity deletion only after the Payload database commit succeeds', async () => {
    const { payload } = makePayload()
    await queueCleanup(payload)
    const events: string[] = []
    const db = payload.db as unknown as {
      commitTransaction: (id: string) => Promise<void>
    }
    db.commitTransaction = async () => {
      events.push('payload-commit')
    }
    const client = makeClient()
    const originalRequest = client.request
    client.request = mock(async (options: { body: { transactionId: string } }) => {
      events.push('sanity-delete')
      return originalRequest(options)
    }) as typeof client.request

    expect(installSanityAssetCleanup({ payload, client, collectionSlugs: ['media'] })).toBe(true)
    await db.commitTransaction('original-transaction')
    expect(events.indexOf('payload-commit')).toBeLessThan(events.indexOf('sanity-delete'))
  })

  test('never calls Sanity when the Payload commit fails', async () => {
    const { payload } = makePayload()
    await queueCleanup(payload)
    const db = payload.db as unknown as {
      commitTransaction: (id: string) => Promise<void>
    }
    db.commitTransaction = async () => {
      throw new Error('transaction rolled back')
    }
    const client = makeClient()
    expect(installSanityAssetCleanup({ payload, client, collectionSlugs: ['media'] })).toBe(true)
    await expect(db.commitTransaction('original-transaction')).rejects.toThrow('rolled back')
    expect(client.delete).not.toHaveBeenCalled()
  })

  test('reports committed Payload changes when the post-commit outbox lookup fails', async () => {
    const { payload, deletedTaskIds, setCleanupReadError } = makePayload()
    await queueCleanup(payload)
    setCleanupReadError(new Error('database connection dropped'))
    const db = payload.db as unknown as {
      commitTransaction: (id: string) => Promise<void>
    }
    const client = makeClient()
    expect(installSanityAssetCleanup({ payload, client, collectionSlugs: ['media'] })).toBe(true)
    await expect(db.commitTransaction('original-transaction')).rejects.toThrow(
      'Payload changes were committed, but Sanity asset cleanup could not be confirmed'
    )
    expect(client.delete).not.toHaveBeenCalled()
    expect(deletedTaskIds).toHaveLength(0)
  })

  test('isolates same-ID transactions from separate Payload database instances', async () => {
    const first = makePayload()
    const second = makePayload()
    await queueCleanup(first.payload)
    await queueCleanup(second.payload)
    const firstClient = makeClient()
    const secondClient = makeClient()
    const firstDb = first.payload.db as unknown as {
      commitTransaction: (id: string) => Promise<void>
    }
    const secondDb = second.payload.db as unknown as {
      commitTransaction: (id: string) => Promise<void>
    }

    expect(
      installSanityAssetCleanup({
        payload: first.payload,
        client: firstClient,
        collectionSlugs: ['media'],
      })
    ).toBe(true)
    expect(
      installSanityAssetCleanup({
        payload: second.payload,
        client: secondClient,
        collectionSlugs: ['media'],
      })
    ).toBe(true)

    await firstDb.commitTransaction('original-transaction')
    expect(firstClient.request.mock.calls[0]?.[0]).toMatchObject({
      body: { mutations: [{ delete: { id: assetId, ifRevisionID: 'rev-1' } }] },
    })
    expect(secondClient.request).not.toHaveBeenCalled()

    await secondDb.commitTransaction('original-transaction')
    expect(secondClient.request.mock.calls[0]?.[0]).toMatchObject({
      body: { mutations: [{ delete: { id: assetId, ifRevisionID: 'rev-1' } }] },
    })
  })
})
