import type { Client } from 'pg'

/**
 * Drops a disposable test database once its sessions have drained.
 *
 * `pool.end()` resolves before its sockets finish closing. A forced drop inside that window
 * terminates a client that is already ending, and the server's 57P01 error then surfaces as an
 * unhandled error in whichever test is running. Waiting on the observable session count removes
 * the race without a fixed delay; the forced drop still handles any session that remains.
 */
export async function dropDatabase(admin: Pick<Client, 'query'>, name: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const { rows } = await admin.query<{ n: number }>(
      'select count(*)::int as n from pg_stat_activity where datname = $1',
      [name]
    )
    if (rows[0]?.n === 0) break
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  await admin.query(`drop database if exists "${name}" with (force)`)
}
