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
}: {
  currentReference?: boolean
  historicalReference?: boolean
  moreCleanupRecords?: boolean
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
    logger: { error: mock(() => undefined) },
    find: mock(async (args: { collection: string; where?: unknown }) => {
      if (args.collection === SANITY_ASSET_CLEANUP_COLLECTION) {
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
  return { payload: payload as unknown as Payload, deletedTaskIds, updates }
}

function makeClient({
  sanityReferences = 0,
  missing = false,
  deleteError,
}: {
  sanityReferences?: number
  missing?: boolean
  deleteError?: Error
} = {}) {
  const client = {
    withConfig: () => client,
    fetch: mock(async () => sanityReferences),
    getDocument: mock(async () => (missing ? null : { _id: assetId })),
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

  test('deletes an unreferenced asset and then removes its durable task', async () => {
    const { payload, deletedTaskIds } = makePayload()
    const client = makeClient()
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.deleted).toBe(1)
    expect(client.delete).toHaveBeenCalledWith(assetId)
    expect(deletedTaskIds).toEqual([1])
  })

  test('keeps a durable retry record when Sanity deletion fails', async () => {
    const { payload, deletedTaskIds, updates } = makePayload()
    const client = makeClient({ deleteError: new Error('rate limited') })
    const result = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs: ['media'],
      transactionId: 'original-transaction',
    })
    expect(result.failed).toBe(1)
    expect(deletedTaskIds).toHaveLength(0)
    expect(updates.at(-1)).toMatchObject({
      attempts: 1,
      lastError: expect.stringContaining('Sanity deletion failed'),
    })
  })

  test('retains the cleanup record when Sanity reports a raced reference conflict', async () => {
    const { payload, deletedTaskIds, updates } = makePayload()
    const conflict = Object.assign(new Error('referenced'), { statusCode: 409 })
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
    expect(client.delete).not.toHaveBeenCalled()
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
    const originalDelete = client.delete
    client.delete = mock(async (id: string) => {
      events.push('sanity-delete')
      return originalDelete(id)
    }) as typeof client.delete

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
    expect(firstClient.delete).toHaveBeenCalledWith(assetId)
    expect(secondClient.delete).not.toHaveBeenCalled()

    await secondDb.commitTransaction('original-transaction')
    expect(secondClient.delete).toHaveBeenCalledWith(assetId)
  })
})
