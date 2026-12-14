import type { SanityClient } from '@sanity/client'
import { APIError, type Payload, type PayloadRequest } from 'payload'
import { lockSanityAssetHash, sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'
import { SANITY_ASSET_CLEANUP_COLLECTION } from './collection'
import { createSanityAssetKey } from './identity'
import {
  type CleanupRecord,
  DELETE_UNRESOLVED,
  asRecord,
  findRecord,
  withCleanupSchema,
} from './cleanupRecords'
import { assertCleanupTransactionCanHoldLock } from './cleanupTransactionGuard'
import { type CleanupOutcome, settleCandidate } from './cleanupSettlement'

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

export type CleanupReport = {
  attempted: number
  deleted: number
  retained: number
  failed: number
  remaining: boolean
}

function retainUnserializableCleanup(req: PayloadRequest, assetId: string): void {
  req.payload.logger.warn(
    { assetId },
    'Retaining the Sanity asset because this database adapter cannot serialize asset cleanup.'
  )
}

/** Called inside the Payload transaction before a new asset association can commit. */
export async function guardSanityAssetAssociation(
  req: PayloadRequest,
  identity: { assetId: string; assetKey: string }
): Promise<void> {
  const hash = sanityAssetHashFromId(identity.assetId)
  if (!hash || !(await lockSanityAssetHash(req, hash))) return
  const record = await withCleanupSchema(() => findRecord(req.payload, identity.assetKey, req))
  if (record?.lastError === DELETE_UNRESOLVED) {
    throw new APIError(
      'Sanity cleanup for these bytes is unresolved. Use a different file or contact your storage administrator.',
      409
    )
  }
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
  if (
    createSanityAssetKey(identity.projectId, identity.dataset, identity.assetId) !==
    identity.assetKey
  ) {
    throw new Error('Sanity asset cleanup identity is incomplete or internally inconsistent.')
  }
  if (!/postgres/.test(req.payload.db.packageName ?? '')) {
    retainUnserializableCleanup(req, identity.assetId)
    return
  }
  if (req.transactionID == null) {
    throw new Error('Sanity asset cleanup requires an active Payload transaction.')
  }
  if (!(await lockSanityAssetHash(req, hash))) {
    retainUnserializableCleanup(req, identity.assetId)
    return
  }

  const existing = await withCleanupSchema(() => findRecord(payload, identity.assetKey, req))
  if (existing?.lastError === DELETE_UNRESOLVED) return
  const transactionId = String(await req.transactionID)
  const requests = requestsForDatabase(req.payload.db)
  const pending = requests.get(transactionId) ?? new Set<PayloadRequest>()
  pending.add(req)
  requests.set(transactionId, pending)
  if (existing) {
    await withCleanupSchema(() =>
      payload.update({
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
    )
    return
  }

  await withCleanupSchema(() =>
    payload.create({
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
  )
}

/** Runs one candidate in its own transaction. Commits only the outcomes that settle the durable state. */
async function processRecord({
  payload,
  client,
  record,
  collectionSlugs,
  claimId,
}: {
  payload: Payload
  client: SanityClient
  record: CleanupRecord
  collectionSlugs: readonly string[]
  claimId?: string
}): Promise<CleanupOutcome> {
  const hash = sanityAssetHashFromId(record.assetId)
  if (!hash || !record.projectId || !record.dataset) return 'failed'
  const db = payload.db
  const transactionID = await db.beginTransaction()
  if (transactionID == null) return 'failed'
  const req = { payload, transactionID } as unknown as PayloadRequest
  let committed = false

  try {
    if (!(await lockSanityAssetHash(req, hash))) {
      throw new Error('PostgreSQL could not serialize this Sanity asset cleanup.')
    }
    await assertCleanupTransactionCanHoldLock(req)
    const settlement = await settleCandidate({
      payload,
      client,
      record,
      collectionSlugs,
      claimId,
      req,
      hash,
    })
    if (settlement.kind === 'fence') {
      await db.commitTransaction(transactionID)
      committed = true
      return await processRecord({
        payload,
        client,
        record,
        collectionSlugs,
        claimId: settlement.deletionId,
      })
    }
    if (settlement.commit) {
      await db.commitTransaction(transactionID)
      committed = true
    }
    return settlement.outcome
  } catch (error) {
    payload.logger.error(
      {
        assetId: record.assetId,
        ...(claimId ? { sanityTransactionId: claimId } : {}),
        projectId: record.projectId,
        dataset: record.dataset,
        error: error instanceof Error ? error.message : String(error),
      },
      claimId
        ? 'Sanity asset deletion could not be confirmed; the durable reuse block remains.'
        : 'Sanity asset cleanup failed; the durable candidate remains pending.'
    )
    return 'failed'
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
        {
          or: [{ lastError: { exists: false } }, { lastError: { not_equals: DELETE_UNRESOLVED } }],
        },
      ],
    },
  })
  for (const raw of records.docs) {
    const record = asRecord(raw)
    if (!record) {
      report.failed += 1
      continue
    }
    report.attempted += 1
    const result = await processRecord({ payload, client, record, collectionSlugs })
    report[result] += 1
  }

  const unresolvedRecords = transactionId
    ? null
    : await payload.find({
        collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
        depth: 0,
        limit: 1,
        overrideAccess: true,
        pagination: false,
        where: { lastError: { equals: DELETE_UNRESOLVED } },
      })
  report.remaining = records.hasNextPage || Boolean(unresolvedRecords?.docs.length)
  return report
}

function forgetCleanupRequests(db: object, transactionId: unknown): void {
  if (transactionId != null) cleanupRequests.get(db)?.delete(String(transactionId))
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
      forgetCleanupRequests(db, transactionId)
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

    let report: CleanupReport
    try {
      report = await retrySanityAssetCleanup({
        payload,
        client,
        collectionSlugs,
        transactionId: requestId,
        limit: 100,
      })
    } catch (error) {
      payload.logger.error(
        { err: error },
        'Payload changes were committed, but Sanity asset cleanup could not be confirmed.'
      )
      throw new Error(
        'Payload changes were committed, but Sanity asset cleanup could not be confirmed. The durable cleanup record remains available; retry with POST /api/sanity-storage/assets/reconcile.',
        { cause: error }
      )
    }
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
      forgetCleanupRequests(db, id instanceof Promise ? await id : id)
    }
  }
  installedAdapters.add(db)
  return true
}
