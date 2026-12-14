import { randomUUID } from 'node:crypto'
import type { SanityClient } from '@sanity/client'
import type { Payload, PayloadRequest } from 'payload'
import {
  hasActiveUploadSession,
  hasPayloadAssetReference,
  hasSanityReference,
} from './cleanupReferences'
import {
  type CleanupRecord,
  DELETE_UNRESOLVED,
  deleteRecord,
  findRecord,
  markRecord,
} from './cleanupRecords'
import { classifyDeleteRejection, deleteSanityAssetAtRevision } from './sanityDeletion'
import { createSanityAssetKey, resolveSanityAssetIdentity } from './identity'
import { CLEANUP_DEADLINE_MS, SANITY_REQUEST_TIMEOUT_MS } from './cleanupTransactionGuard'

export type CleanupOutcome = 'deleted' | 'retained' | 'failed'

/**
 * `settled` ends the candidate with an outcome. The caller commits the transaction only when `commit`
 * is true, so a `false` outcome rolls back. `fence` means the reuse fence was committed and the candidate
 * must be attempted again under `deletionId`.
 */
export type CleanupSettlement =
  | { kind: 'settled'; outcome: CleanupOutcome; commit: boolean }
  | { kind: 'fence'; deletionId: string }

export type CleanupAttempt = {
  payload: Payload
  client: SanityClient
  record: CleanupRecord
  collectionSlugs: readonly string[]
  claimId?: string
  req: PayloadRequest
  hash: string
}

/** True when the record no longer matches the scheduled identity or the configured Sanity project and dataset. */
export function candidateIdentityMismatch(
  current: CleanupRecord,
  record: CleanupRecord,
  configured: { projectId?: string; dataset?: string }
): boolean {
  const expectedKey = createSanityAssetKey(record.projectId, record.dataset, record.assetId)
  return (
    expectedKey !== current.assetKey ||
    current.projectId !== record.projectId ||
    current.dataset !== record.dataset ||
    current.assetId !== record.assetId ||
    configured.projectId !== record.projectId ||
    configured.dataset !== record.dataset
  )
}

/** True when the live Sanity document is not the candidate: another identity, asset type, or content hash. */
export function liveAssetMismatch({
  liveAsset,
  liveAssetKey,
  assetKey,
  assetId,
  hash,
}: {
  liveAsset: { _type?: unknown; sha1hash?: unknown }
  liveAssetKey: string | undefined
  assetKey: string
  assetId: string
  hash: string
}): boolean {
  const expectedType = assetId.startsWith('image-') ? 'sanity.imageAsset' : 'sanity.fileAsset'
  return (
    liveAssetKey !== assetKey || liveAsset._type !== expectedType || liveAsset.sha1hash !== hash
  )
}

/**
 * Decides one candidate's outcome and records it. Reads are bounded and fail closed: a transient
 * failure throws, which the caller rolls back so the durable candidate stays pending.
 */
export async function settleCandidate(attempt: CleanupAttempt): Promise<CleanupSettlement> {
  const { payload, client, record, collectionSlugs, claimId, req, hash } = attempt
  const settle = (outcome: CleanupOutcome, commit: boolean): CleanupSettlement => ({
    kind: 'settled',
    outcome,
    commit,
  })

  const current = await findRecord(payload, record.assetKey, req)
  if (!current) return settle('deleted', false)

  const unresolved = current.lastError === DELETE_UNRESOLVED
  if (claimId ? !unresolved || current.transactionId !== claimId : unresolved) {
    return settle('failed', false)
  }

  if (candidateIdentityMismatch(current, record, client.config())) {
    payload.logger.warn(
      { assetId: record.assetId, projectId: record.projectId, dataset: record.dataset },
      'Retaining a Sanity cleanup candidate because its configured project or dataset identity changed.'
    )
    await markRecord(
      payload,
      current.id,
      {
        status: 'retained',
        lastError: 'The cleanup identity does not match the configured Sanity project and dataset.',
      },
      req
    )
    return settle('retained', true)
  }

  if (!unresolved && (await hasActiveUploadSession(payload, req, current))) {
    await markRecord(payload, current.id, { status: 'retained' }, req)
    return settle('retained', true)
  }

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
    await deleteRecord(payload, current.id, req)
    return settle('deleted', true)
  }

  const liveAsset = assetDoc as unknown as {
    _type?: unknown
    _rev?: unknown
    sha1hash?: unknown
  }
  const liveIdentity = resolveSanityAssetIdentity(assetDoc, record.projectId, record.dataset)
  if (
    liveAssetMismatch({
      liveAsset,
      liveAssetKey: liveIdentity?.assetKey,
      assetKey: current.assetKey,
      assetId: record.assetId,
      hash,
    })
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
    return settle('retained', true)
  }
  if (typeof liveAsset._rev !== 'string' || liveAsset._rev.length === 0) {
    await markRecord(
      payload,
      current.id,
      {
        status: 'retained',
        lastError: 'The live Sanity asset has no revision ID for a conditional delete.',
      },
      req
    )
    return settle('retained', true)
  }
  if (await hasPayloadAssetReference(payload, collectionSlugs, record.assetId, req)) {
    await markRecord(
      payload,
      current.id,
      {
        status: 'retained',
        lastError: 'The asset is still used by a Payload media row or version.',
      },
      req
    )
    return settle('retained', true)
  }
  if (await hasSanityReference(cleanupClient, record.assetId, signal)) {
    await markRecord(
      payload,
      current.id,
      { status: 'retained', lastError: 'The asset is referenced by a Sanity document.' },
      req
    )
    return settle('retained', true)
  }

  if (!claimId) {
    // The fence is committed before any mutation is sent. It survives the loss of this process,
    // its database connection, or the response from Sanity.
    const deletionId = randomUUID()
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
    return { kind: 'fence', deletionId }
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
    const rejection = classifyDeleteRejection(error)
    if (rejection === 'unexpected') throw error
    const conflict = rejection === 'reference-conflict'
    await markRecord(
      payload,
      current.id,
      conflict
        ? {
            status: 'retained',
            lastError: 'Sanity rejected deletion because a document references the asset.',
          }
        : {
            status: 'pending',
            lastError: 'Sanity rejected the deletion; verify the upstream error before retrying.',
          },
      req
    )
    return settle(conflict ? 'retained' : 'failed', true)
  }
  await deleteRecord(payload, current.id, req)
  return settle('deleted', true)
}
