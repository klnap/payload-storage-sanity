import type { PayloadRequest } from 'payload'

export const SANITY_REQUEST_TIMEOUT_MS = 15_000
export const CLEANUP_DEADLINE_MS = 45_000
const IDLE_TRANSACTION_TIMEOUT_MARGIN_MS = 5_000
const TRANSACTION_TIMEOUT_MARGIN_MS = 5_000

/**
 * Refuses to run cleanup unless PostgreSQL keeps the asset lock for the whole bounded Sanity
 * deadline. A shorter idle or transaction timeout could release the lock mid-request.
 */
export async function assertCleanupTransactionCanHoldLock(req: PayloadRequest): Promise<void> {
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
