import type { SanityClient } from '@sanity/client'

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

/**
 * Classifies a failed conditional delete. Only a reference conflict or a listed rejection status
 * proves that Sanity did not delete the asset. Anything else keeps the committed reuse fence.
 */
export function classifyDeleteRejection(
  error: unknown
): 'reference-conflict' | 'rejected' | 'unexpected' {
  if (isSanityReferenceConflict(error)) return 'reference-conflict'
  // An unclassified 409 can be a reused transaction ID. It does not prove that this delete
  // failed, so it stays unexpected and must not clear the committed fence.
  return [400, 401, 403, 422, 429].some((code) => code === sanityStatus(error))
    ? 'rejected'
    : 'unexpected'
}

/** Deletes the asset only at the revision that was verified, then checks Sanity's acknowledgement. */
export async function deleteSanityAssetAtRevision(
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
