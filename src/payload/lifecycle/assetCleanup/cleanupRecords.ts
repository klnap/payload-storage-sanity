import type { Payload, PayloadRequest } from 'payload'
import { SANITY_ASSET_CLEANUP_COLLECTION } from './collection'

export const DELETE_UNRESOLVED = 'Sanity deletion outcome is unresolved; asset reuse is blocked.'

export type CleanupRecord = {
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

/** Maps a missing or incompatible cleanup table error to the migration instruction. */
export async function withCleanupSchema<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    throw explainMissingCleanupSchema(error)
  }
}

export function asRecord(value: unknown): CleanupRecord | null {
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

export async function findRecord(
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

export async function markRecord(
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

export async function deleteRecord(
  payload: Payload,
  id: number | string,
  req: PayloadRequest
): Promise<void> {
  await payload.delete({
    collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
    id,
    overrideAccess: true,
    req,
  })
}
