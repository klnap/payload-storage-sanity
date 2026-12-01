import type { SanityClient } from '@sanity/client'
import type { Payload, PayloadRequest } from 'payload'
import { SANITY_ASSET_CLEANUP_COLLECTION } from './collection'
import { lockSanityAssetHash, sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'

const PAGE_SIZE = 100
const MAX_SCAN_PAGES = 50
const installedAdapters = new WeakSet<object>()
const cleanupRequests = new WeakMap<object, Map<string, Set<PayloadRequest>>>()

function requestsForDatabase(db: object): Map<string, Set<PayloadRequest>> {
  let requests = cleanupRequests.get(db)
  if (!requests) {
    requests = new Map()
    cleanupRequests.set(db, requests)
  }
  return requests
}

type CleanupRecord = {
  id: number | string
  assetKey: string
  projectId: string
  dataset: string
  assetId: string
  transactionId: string
  status: 'pending' | 'retained'
  attempts: number
}

export type CleanupReport = {
  attempted: number
  deleted: number
  retained: number
  failed: number
  remaining: boolean
}

function asRecord(value: unknown): CleanupRecord | null {
  if (value == null || typeof value !== 'object') return null
  const record = value as Partial<CleanupRecord>
  return (typeof record.id === 'number' || typeof record.id === 'string') &&
    typeof record.assetKey === 'string' &&
    typeof record.projectId === 'string' &&
    typeof record.dataset === 'string' &&
    typeof record.assetId === 'string' &&
    typeof record.transactionId === 'string' &&
    (record.status === 'pending' || record.status === 'retained') &&
    typeof record.attempts === 'number'
    ? (record as CleanupRecord)
    : null
}

function isSanityReferenceConflict(error: unknown): boolean {
  if (error == null || typeof error !== 'object') return false
  const candidate = error as {
    statusCode?: unknown
    response?: { statusCode?: unknown }
  }
  return candidate.statusCode === 409 || candidate.response?.statusCode === 409
}

async function findRecord(
  payload: Payload,
  assetKey: string,
  req?: PayloadRequest
): Promise<CleanupRecord | null> {
  const result = await payload.find({
    collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    req,
    where: { assetKey: { equals: assetKey } },
  })
  return asRecord(result.docs[0])
}

export async function scheduleSanityAssetCleanup(
  payload: Payload,
  req: PayloadRequest,
  identity: {
    projectId: string
    dataset: string
    assetId: string
    assetKey: string
  }
): Promise<void> {
  const hash = sanityAssetHashFromId(identity.assetId)
  if (!hash) return
  if (!/postgres/.test(req.payload.db.packageName ?? '')) {
    req.payload.logger.warn(
      { assetId: identity.assetId },
      'Retaining the Sanity asset because this database adapter cannot serialize asset cleanup.'
    )
    return
  }
  if (req.transactionID == null) {
    throw new Error('Sanity asset cleanup requires an active Payload transaction.')
  }
  if (!(await lockSanityAssetHash(req, hash))) {
    req.payload.logger.warn(
      { assetId: identity.assetId },
      'Retaining the Sanity asset because this database adapter cannot serialize asset cleanup.'
    )
    return
  }

  const existing = await findRecord(payload, identity.assetKey, req)
  const transactionId = String(await req.transactionID)
  const requests =
    requestsForDatabase(req.payload.db).get(transactionId) ?? new Set<PayloadRequest>()
  requests.add(req)
  requestsForDatabase(req.payload.db).set(transactionId, requests)
  if (existing) {
    await payload.update({
      collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
      id: existing.id,
      data: {
        transactionId,
        status: 'pending',
        lastError: null,
        lastAttemptAt: null,
      },
      overrideAccess: true,
      req,
    })
    return
  }

  await payload.create({
    collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
    data: {
      assetKey: identity.assetKey,
      projectId: identity.projectId,
      dataset: identity.dataset,
      assetId: identity.assetId,
      transactionId,
      status: 'pending',
      attempts: 0,
    },
    overrideAccess: true,
    req,
  })
}

function assetReferenceWhere(assetId: string, version = false) {
  const root = version ? 'version.' : ''
  return {
    or: [
      { [`${root}sanity.asset._id`]: { equals: assetId } },
      { [`${root}poster.sanity.asset._id`]: { equals: assetId } },
    ],
  }
}

async function hasPayloadAssetReference(
  payload: Payload,
  collectionSlugs: readonly string[],
  assetId: string,
  req: PayloadRequest
): Promise<boolean> {
  for (const slug of collectionSlugs) {
    for (const draft of [false, true]) {
      for (let page = 1; page <= MAX_SCAN_PAGES; page += 1) {
        const found = await payload.find({
          collection: slug as never,
          depth: 0,
          draft,
          limit: PAGE_SIZE,
          locale: 'all',
          overrideAccess: true,
          page,
          pagination: true,
          req,
          where: assetReferenceWhere(assetId),
        })
        if (found.docs.length > 0) return true
        if (!found.hasNextPage) break
        if (page === MAX_SCAN_PAGES) throw new Error('Payload asset reference scan limit exceeded.')
      }
    }

    const config = payload.config.collections.find((entry) => entry.slug === slug)
    if (!config?.versions) continue
    for (let page = 1; page <= MAX_SCAN_PAGES; page += 1) {
      const found = await payload.findVersions({
        collection: slug as never,
        depth: 0,
        limit: PAGE_SIZE,
        locale: 'all',
        overrideAccess: true,
        page,
        pagination: true,
        req,
        where: assetReferenceWhere(assetId, true) as never,
      })
      if (found.docs.length > 0) return true
      if (!found.hasNextPage) break
      if (page === MAX_SCAN_PAGES) throw new Error('Payload version reference scan limit exceeded.')
    }
  }
  return false
}

async function hasSanityReference(client: SanityClient, assetId: string): Promise<boolean> {
  const rawClient = client.withConfig({ perspective: 'raw', useCdn: false })
  const count = await rawClient.fetch<number>('count(*[references($assetId)])', { assetId })
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error('Sanity returned an invalid reference count.')
  }
  return count > 0
}

async function markRecord(
  payload: Payload,
  id: number | string,
  data: Record<string, unknown>,
  req: PayloadRequest
): Promise<void> {
  await payload.update({
    collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
    id,
    data: { ...data, lastAttemptAt: new Date().toISOString() },
    overrideAccess: true,
    req,
  })
}

async function processRecord({
  payload,
  client,
  record,
  collectionSlugs,
}: {
  payload: Payload
  client: SanityClient
  record: CleanupRecord
  collectionSlugs: readonly string[]
}): Promise<'deleted' | 'retained' | 'failed'> {
  const hash = sanityAssetHashFromId(record.assetId)
  if (!hash || !record.projectId || !record.dataset) return 'failed'
  const db = payload.db
  const transactionID = await db.beginTransaction()
  if (transactionID == null) return 'failed'
  const req = { payload, transactionID } as unknown as PayloadRequest
  let committed = false
  let outcome: 'deleted' | 'retained' | 'failed' = 'failed'

  try {
    if (!(await lockSanityAssetHash(req, hash))) {
      throw new Error('PostgreSQL could not serialize this Sanity asset cleanup.')
    }
    const current = await findRecord(payload, record.assetKey, req)
    if (!current) {
      outcome = 'deleted'
      return outcome
    }

    const assetDoc = await client.getDocument(record.assetId)
    if (!assetDoc) {
      await payload.delete({
        collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
        id: current.id,
        overrideAccess: true,
        req,
      })
      outcome = 'deleted'
    } else if (await hasPayloadAssetReference(payload, collectionSlugs, record.assetId, req)) {
      await markRecord(
        payload,
        current.id,
        {
          status: 'retained',
          lastError: 'The asset is still used by a Payload media row or version.',
        },
        req
      )
      outcome = 'retained'
    } else if (await hasSanityReference(client, record.assetId)) {
      await markRecord(
        payload,
        current.id,
        {
          status: 'retained',
          lastError: 'The asset is referenced by a Sanity document.',
        },
        req
      )
      outcome = 'retained'
    } else {
      try {
        await client.delete(record.assetId)
      } catch (error) {
        if (!isSanityReferenceConflict(error)) throw error
        await markRecord(
          payload,
          current.id,
          {
            status: 'retained',
            lastError: 'Sanity rejected deletion because a document references the asset.',
          },
          req
        )
        outcome = 'retained'
        await db.commitTransaction(transactionID)
        committed = true
        return outcome
      }
      await payload.delete({
        collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
        id: current.id,
        overrideAccess: true,
        req,
      })
      outcome = 'deleted'
    }

    await db.commitTransaction(transactionID)
    committed = true
    return outcome
  } catch (error) {
    outcome = 'failed'
    payload.logger.error(
      {
        assetId: record.assetId,
        projectId: record.projectId,
        dataset: record.dataset,
        error: error instanceof Error ? error.message : String(error),
      },
      'Sanity asset cleanup failed; a durable retry record was retained.'
    )
    return outcome
  } finally {
    if (!committed) await db.rollbackTransaction(transactionID).catch(() => undefined)
  }
}

/** Attempts pending cleanup records for one committed Payload transaction or an explicit retry. */
export async function retrySanityAssetCleanup({
  payload,
  client,
  collectionSlugs,
  transactionId,
  limit = 100,
}: {
  payload: Payload
  client: SanityClient
  collectionSlugs: readonly string[]
  transactionId?: string
  limit?: number
}): Promise<CleanupReport> {
  const report: CleanupReport = {
    attempted: 0,
    deleted: 0,
    retained: 0,
    failed: 0,
    remaining: false,
  }
  const records = await payload.find({
    collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
    depth: 0,
    limit: Math.min(Math.max(1, limit), 500),
    overrideAccess: true,
    page: 1,
    pagination: true,
    sort: 'lastAttemptAt',
    where: {
      and: [
        ...(transactionId ? [{ transactionId: { equals: transactionId } }] : []),
        { status: transactionId ? { equals: 'pending' } : { in: ['pending', 'retained'] } },
      ],
    },
  })
  report.remaining = records.hasNextPage

  for (const raw of records.docs) {
    const record = asRecord(raw)
    if (!record) {
      report.failed += 1
      continue
    }
    report.attempted += 1
    const result = await processRecord({ payload, client, record, collectionSlugs })
    report[result] += 1
    if (result === 'failed') {
      // Do not create a second failure path if the database is temporarily unavailable.
      try {
        const current = await findRecord(payload, record.assetKey)
        if (current) {
          await payload.update({
            collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
            id: current.id,
            data: {
              attempts: current.attempts + 1,
              lastAttemptAt: new Date().toISOString(),
              lastError: 'Sanity deletion failed; see Payload server logs for the current error.',
            },
            overrideAccess: true,
          })
        }
      } catch {
        // The existing durable record remains available for a later retry.
      }
    }
  }
  return report
}

/** Installs a post-commit callback on Payload's documented database adapter transaction method. */
export function installSanityAssetCleanup({
  payload,
  client,
  collectionSlugs,
}: {
  payload: Payload
  client: SanityClient
  collectionSlugs: readonly string[]
}): boolean {
  const db = payload.db as typeof payload.db & {
    packageName?: string
    commitTransaction: (id?: unknown) => Promise<unknown>
  }
  if (!/postgres/.test(db.packageName ?? '') || installedAdapters.has(db)) return false

  const commit = db.commitTransaction.bind(db)
  const rollback = db.rollbackTransaction.bind(db)
  db.commitTransaction = async (id) => {
    const transactionId = id instanceof Promise ? await id : id
    try {
      await commit(id)
    } catch (error) {
      if (transactionId != null) cleanupRequests.get(db)?.delete(String(transactionId))
      throw error
    }
    if (transactionId == null) return

    const requestId = String(transactionId)
    const databaseRequests = cleanupRequests.get(db)
    if (!databaseRequests) return
    const requests = databaseRequests.get(requestId)
    databaseRequests.delete(requestId)
    if (!requests?.size) return
    for (const request of requests) {
      delete request.transactionID
    }

    const report = await retrySanityAssetCleanup({
      payload,
      client,
      collectionSlugs,
      transactionId: requestId,
      limit: 100,
    })
    if (report.failed > 0 || report.remaining) {
      throw new Error(
        `Payload changes were committed, but Sanity asset cleanup is incomplete (${report.failed} failed; more work: ${report.remaining}). Retry with POST /api/sanity-storage/assets/reconcile.`
      )
    }
  }
  db.rollbackTransaction = async (id) => {
    try {
      await rollback(id)
    } finally {
      const transactionId = id instanceof Promise ? await id : id
      if (transactionId != null) cleanupRequests.get(db)?.delete(String(transactionId))
    }
  }
  installedAdapters.add(db)
  return true
}
