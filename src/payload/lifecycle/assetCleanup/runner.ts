import { randomUUID } from 'node:crypto'
import type { SanityClient } from '@sanity/client'
import { APIError, type Payload, type PayloadRequest } from 'payload'
import { lockSanityAssetHash, sanityAssetHashFromId } from '@/payload/lifecycle/asset-lock'
import { NATIVE_AUDIENCE } from '@/payload/upload-transport/nativeEvidence'
import { SANITY_UPLOAD_SESSION_COLLECTION } from '@/payload/upload-transport/sessionCollection'
import { SANITY_ASSET_CLEANUP_COLLECTION } from './collection'
import { createSanityAssetKey, resolveSanityAssetIdentity } from './identity'

const SANITY_REQUEST_TIMEOUT_MS = 15_000
const CLEANUP_DEADLINE_MS = 45_000
const IDLE_TRANSACTION_TIMEOUT_MARGIN_MS = 5_000
const TRANSACTION_TIMEOUT_MARGIN_MS = 5_000
const DELETE_UNRESOLVED = 'Sanity deletion outcome is unresolved; asset reuse is blocked.'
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
  lastError?: string | null
}

export type CleanupReport = {
  attempted: number
  deleted: number
  retained: number
  failed: number
  remaining: boolean
}

function explainMissingCleanupSchema(error: unknown): unknown {
  const visited = new Set<object>()
  let current = error
  let missingSchema = false
  while (current != null && typeof current === 'object' && !visited.has(current)) {
    visited.add(current)
    const candidate = current as { code?: unknown; cause?: unknown }
    if (candidate.code === '42P01' || candidate.code === '42703') {
      missingSchema = true
      break
    }
    current = candidate.cause
  }
  if (!missingSchema) return error
  return new Error(
    'Sanity asset cleanup state is missing or incompatible. Generate and apply the Payload database migration for the hidden sanity-storage-asset-cleanup collection, or set deleteSanityAssets: false until the migration is applied.',
    { cause: error }
  )
}

async function assertCleanupTransactionCanHoldLock(req: PayloadRequest): Promise<void> {
  const transactionId = await req.transactionID
  const session =
    transactionId == null ? undefined : req.payload.db.sessions?.[String(transactionId)]
  const tx = session?.db as
    | { execute: (query: string) => Promise<{ rows: Array<Record<string, unknown>> }> }
    | undefined
  if (!tx) throw new Error('Sanity cleanup cannot verify its PostgreSQL transaction timeout.')

  const result = await tx.execute(
    `select
       max(setting::int) filter (where name = 'idle_in_transaction_session_timeout') as idle_timeout_ms,
       max(setting::int) filter (where name = 'transaction_timeout') as transaction_timeout_ms,
       extract(epoch from (clock_timestamp() - transaction_timestamp())) * 1000 as transaction_age_ms
     from pg_settings
     where name in ('idle_in_transaction_session_timeout', 'transaction_timeout')`
  )
  const row = result.rows[0]
  if (row?.idle_timeout_ms == null || row.transaction_age_ms == null) {
    throw new Error('Sanity cleanup could not read PostgreSQL transaction timeout settings.')
  }
  const idleTimeoutMs = Number(row?.idle_timeout_ms)
  const transactionTimeoutMs =
    row?.transaction_timeout_ms == null ? 0 : Number(row.transaction_timeout_ms)
  const transactionAgeMs = Number(row?.transaction_age_ms)
  if (
    !Number.isSafeInteger(idleTimeoutMs) ||
    idleTimeoutMs < 0 ||
    !Number.isSafeInteger(transactionTimeoutMs) ||
    transactionTimeoutMs < 0 ||
    !Number.isFinite(transactionAgeMs) ||
    transactionAgeMs < 0
  ) {
    throw new Error('Sanity cleanup could not read PostgreSQL idle transaction timeout settings.')
  }
  if (
    idleTimeoutMs !== 0 &&
    idleTimeoutMs <= SANITY_REQUEST_TIMEOUT_MS + IDLE_TRANSACTION_TIMEOUT_MARGIN_MS
  ) {
    throw new Error(
      'Sanity cleanup requires PostgreSQL idle_in_transaction_session_timeout to be disabled or greater than 20 seconds so the asset lock remains held during bounded Sanity requests.'
    )
  }
  if (
    transactionTimeoutMs !== 0 &&
    transactionTimeoutMs - transactionAgeMs <= CLEANUP_DEADLINE_MS + TRANSACTION_TIMEOUT_MARGIN_MS
  ) {
    throw new Error(
      'Sanity cleanup requires at least 50 seconds remaining in the PostgreSQL transaction_timeout window so the asset lock remains held during bounded Sanity requests. Increase the session or role timeout, or disable automatic Sanity asset cleanup.'
    )
  }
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

function sanityStatus(error: unknown): unknown {
  if (error == null || typeof error !== 'object') return undefined
  const response = error as { statusCode?: unknown; response?: { statusCode?: unknown } }
  return response.statusCode ?? response.response?.statusCode
}

function isSanityReferenceConflict(error: unknown): boolean {
  if (error == null || typeof error !== 'object') return false
  const candidate = error as {
    details?: { items?: Array<{ error?: { description?: unknown } }> }
  }
  if (sanityStatus(error) !== 409) return false
  return Boolean(
    candidate.details?.items?.some(
      (item) =>
        typeof item.error?.description === 'string' &&
        item.error.description.includes('references to it from')
    )
  )
}

async function deleteSanityAssetAtRevision(
  client: SanityClient,
  dataset: string,
  assetId: string,
  revisionId: string,
  transactionId: string,
  signal: AbortSignal
): Promise<void> {
  const result = await client.request<{
    transactionId?: unknown
    results?: Array<{ id?: unknown; documentId?: unknown; operation?: unknown }>
  }>({
    url: `/data/mutate/${encodeURIComponent(dataset)}`,
    method: 'POST',
    query: { returnIds: 'true' },
    body: { transactionId, mutations: [{ delete: { id: assetId, ifRevisionID: revisionId } }] },
    maxRetries: 0,
    signal,
  })
  if (
    result?.transactionId !== transactionId ||
    !Array.isArray(result.results) ||
    result.results.length !== 1 ||
    (result.results[0]?.id ?? result.results[0]?.documentId) !== assetId ||
    !['delete', 'none'].some((operation) => operation === result.results?.[0]?.operation)
  ) {
    throw new Error('Sanity returned no valid acknowledgement for the asset deletion.')
  }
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

/** Called inside the Payload transaction before a new asset association can commit. */
export async function guardSanityAssetAssociation(
  req: PayloadRequest,
  identity: { assetId: string; assetKey: string }
): Promise<void> {
  const hash = sanityAssetHashFromId(identity.assetId)
  if (!hash || !(await lockSanityAssetHash(req, hash))) return
  let record: CleanupRecord | null
  try {
    record = await findRecord(req.payload, identity.assetKey, req)
  } catch (error) {
    throw explainMissingCleanupSchema(error)
  }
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

  let existing: CleanupRecord | null
  try {
    existing = await findRecord(payload, identity.assetKey, req)
  } catch (error) {
    throw explainMissingCleanupSchema(error)
  }
  if (existing?.lastError === DELETE_UNRESOLVED) return
  const transactionId = String(await req.transactionID)
  const requests =
    requestsForDatabase(req.payload.db).get(transactionId) ?? new Set<PayloadRequest>()
  requests.add(req)
  requestsForDatabase(req.payload.db).set(transactionId, requests)
  if (existing) {
    try {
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
    } catch (error) {
      throw explainMissingCleanupSchema(error)
    }
    return
  }

  try {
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
  } catch (error) {
    throw explainMissingCleanupSchema(error)
  }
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
      const found = await payload.find({
        collection: slug as never,
        depth: 0,
        draft,
        limit: 1,
        locale: 'all',
        overrideAccess: true,
        pagination: false,
        req,
        where: assetReferenceWhere(assetId),
      })
      if (found.docs.length > 0) return true
    }

    const config = payload.config.collections.find((entry) => entry.slug === slug)
    if (!config?.versions) continue
    const found = await payload.findVersions({
      collection: slug as never,
      depth: 0,
      limit: 1,
      locale: 'all',
      overrideAccess: true,
      pagination: false,
      req,
      where: assetReferenceWhere(assetId, true) as never,
    })
    if (found.docs.length > 0) return true
  }
  return false
}

async function hasSanityReference(
  client: SanityClient,
  assetId: string,
  signal: AbortSignal
): Promise<boolean> {
  const rawClient = client.withConfig({ perspective: 'raw', useCdn: false })
  const count = await rawClient.fetch<number>(
    'count(*[references($assetId)])',
    { assetId },
    { signal }
  )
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
  claimId,
}: {
  payload: Payload
  client: SanityClient
  record: CleanupRecord
  collectionSlugs: readonly string[]
  claimId?: string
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
    await assertCleanupTransactionCanHoldLock(req)
    const current = await findRecord(payload, record.assetKey, req)
    if (!current) {
      outcome = 'deleted'
      return outcome
    }

    const unresolved = current.lastError === DELETE_UNRESOLVED
    if (claimId ? !unresolved || current.transactionId !== claimId : unresolved) return 'failed'

    const config = client.config()
    const expectedKey = createSanityAssetKey(record.projectId, record.dataset, record.assetId)
    if (
      expectedKey !== current.assetKey ||
      current.projectId !== record.projectId ||
      current.dataset !== record.dataset ||
      current.assetId !== record.assetId ||
      config.projectId !== record.projectId ||
      config.dataset !== record.dataset
    ) {
      payload.logger.warn(
        { assetId: record.assetId, projectId: record.projectId, dataset: record.dataset },
        'Retaining a Sanity cleanup candidate because its configured project or dataset identity changed.'
      )
      await markRecord(
        payload,
        current.id,
        {
          status: 'retained',
          lastError:
            'The cleanup identity does not match the configured Sanity project and dataset.',
        },
        req
      )
      outcome = 'retained'
    } else if (
      !unresolved &&
      payload.collections?.[SANITY_UPLOAD_SESSION_COLLECTION] &&
      (
        await payload.find({
          collection: SANITY_UPLOAD_SESSION_COLLECTION as never,
          depth: 0,
          limit: 1,
          overrideAccess: true,
          req,
          where: {
            and: [
              { audience: { equals: NATIVE_AUDIENCE } },
              { kind: { in: ['processing', 'claim'] } },
              { expiresAt: { greater_than: Date.now() } },
              { projectId: { equals: current.projectId } },
              { dataset: { equals: current.dataset } },
              {
                or: [
                  { assetId: { equals: current.assetId } },
                  { processingSourceAssetId: { equals: current.assetId } },
                  { processingPosterAssetId: { equals: current.assetId } },
                ],
              },
            ],
          },
        })
      ).docs.length
    ) {
      await markRecord(payload, current.id, { status: 'retained' }, req)
      outcome = 'retained'
    } else {
      // Reconciliation is bounded and fail-closed. Transient reads return to the durable outbox
      // instead of multiplying retries while a PostgreSQL asset lock is held.
      const cleanupClient = client.withConfig({
        maxRetries: 0,
        timeout: SANITY_REQUEST_TIMEOUT_MS,
        useCdn: false,
      })
      const signal = AbortSignal.timeout(CLEANUP_DEADLINE_MS)
      const assetDoc = await cleanupClient.getDocument(record.assetId, { signal })
      if (!assetDoc) {
        await payload.delete({
          collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
          id: current.id,
          overrideAccess: true,
          req,
        })
        outcome = 'deleted'
      } else {
        const liveAsset = assetDoc as unknown as {
          _type?: unknown
          _rev?: unknown
          sha1hash?: unknown
        }
        const liveIdentity = resolveSanityAssetIdentity(assetDoc, record.projectId, record.dataset)
        const expectedType = record.assetId.startsWith('image-')
          ? 'sanity.imageAsset'
          : 'sanity.fileAsset'
        if (
          liveIdentity?.assetKey !== current.assetKey ||
          liveAsset._type !== expectedType ||
          liveAsset.sha1hash !== hash
        ) {
          await markRecord(
            payload,
            current.id,
            {
              status: 'retained',
              lastError: 'The live Sanity asset identity does not match the cleanup candidate.',
            },
            req
          )
          outcome = 'retained'
        } else if (typeof liveAsset._rev !== 'string' || liveAsset._rev.length === 0) {
          await markRecord(
            payload,
            current.id,
            {
              status: 'retained',
              lastError: 'The live Sanity asset has no revision ID for a conditional delete.',
            },
            req
          )
          outcome = 'retained'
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
        } else if (await hasSanityReference(cleanupClient, record.assetId, signal)) {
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
          if (!claimId) {
            const deletionId = randomUUID()
            // Commit the fence before sending a mutation. It survives the loss of this
            // process, its database connection, or the response from Sanity.
            await markRecord(
              payload,
              current.id,
              {
                lastError: DELETE_UNRESOLVED,
                attempts: current.attempts + 1,
                transactionId: deletionId,
              },
              req
            )
            await db.commitTransaction(transactionID)
            committed = true
            return await processRecord({
              payload,
              client,
              record,
              collectionSlugs,
              claimId: deletionId,
            })
          }
          try {
            await deleteSanityAssetAtRevision(
              cleanupClient,
              record.dataset,
              record.assetId,
              liveAsset._rev,
              claimId,
              signal
            )
          } catch (error) {
            const conflict = isSanityReferenceConflict(error)
            // An unclassified 409 can be a reused transaction ID. It does not prove
            // that this delete failed and must not clear the committed fence.
            if (
              !conflict &&
              ![400, 401, 403, 422, 429].some((code) => code === sanityStatus(error))
            ) {
              throw error
            }
            await markRecord(
              payload,
              current.id,
              {
                status: conflict ? 'retained' : 'pending',
                lastError: conflict
                  ? 'Sanity rejected deletion because a document references the asset.'
                  : 'Sanity rejected the deletion; verify the upstream error before retrying.',
              },
              req
            )
            outcome = conflict ? 'retained' : 'failed'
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
      }
    }

    await db.commitTransaction(transactionID)
    committed = true
    return outcome
  } catch (error) {
    outcome = 'failed'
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
      const transactionId = id instanceof Promise ? await id : id
      if (transactionId != null) cleanupRequests.get(db)?.delete(String(transactionId))
    }
  }
  installedAdapters.add(db)
  return true
}
