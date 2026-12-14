import { describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { BasePayload, buildConfig } from 'payload'
import { Client } from 'pg'
import { retrySanityAssetCleanup } from '../../src/payload/lifecycle/assetCleanup'
import { SANITY_ASSET_CLEANUP_COLLECTION } from '../../src/payload/lifecycle/assetCleanup/collection'
import { sanityStorage } from '../../src/payload/plugin'
import { createSanityClient } from '../../src/sanity/client'
import { dropDatabase } from '../helpers/dropDatabase'
import { createSanityFixture, pngVariant, uploadFile } from '../helpers/sanityFixture'

const baseUrl = process.env.PAYLOAD_STORAGE_SANITY_TEST_DATABASE_URL?.trim()
const childDatabase = process.env.PSS_CRASH_CHILD_DATABASE
const phases = ['before-submit', 'after-submit', 'before-local-ack'] as const
const image = pngVariant(50)
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = 'true'

async function start(url: string, push: boolean) {
  const fixture = createSanityFixture()
  const sanity = {
    projectId: 'demo',
    dataset: 'production',
    token: 'synthetic-fixture-token',
    resolveFetch: fixture.resolveFetch,
  }
  const payload = new BasePayload()
  await payload.init({
    config: await buildConfig({
      secret: 'fixture-only-asset-crash-test',
      db: postgresAdapter({ push, pool: { connectionString: url, max: 3 } }),
      collections: [{ slug: 'media', upload: true, fields: [] }],
      plugins: [sanityStorage({ ...sanity, collections: { media: true } })],
    }),
  })
  return { payload, fixture, client: createSanityClient(sanity) }
}

function parked(): Promise<never> {
  return new Promise(() => undefined)
}

if (childDatabase) {
  it('pauses at a crash barrier in its own application process', async () => {
    const { payload, fixture } = await start(childDatabase, true)
    const media = await payload.create({
      collection: 'media',
      data: {},
      file: uploadFile(image, 'crash-fixture.png'),
    } as never)
    const notifyBarrier = () => {
      process.send?.({ mediaId: media.id, completedDeletes: fixture.deleteAttempts.length })
    }
    const phase = process.env.PSS_CRASH_CHILD_PHASE
    if (phase === 'before-submit') {
      fixture.beforeReferenceQuery = async () => {
        fixture.beforeReferenceQuery = async () => {
          notifyBarrier()
          await parked()
        }
      }
    } else if (phase === 'after-submit') {
      fixture.beforeDelete = async () => {
        notifyBarrier()
        return parked()
      }
    } else {
      const deleteRecord = payload.delete.bind(payload)
      payload.delete = ((args: Parameters<typeof payload.delete>[0]) => {
        if (args.collection === SANITY_ASSET_CLEANUP_COLLECTION) {
          notifyBarrier()
          return parked()
        }
        return deleteRecord(args)
      }) as typeof payload.delete
    }
    await payload.delete({ collection: 'media', id: media.id })
    throw new Error('The child reached the end of the delete instead of a crash barrier.')
  })
} else {
  describe.skipIf(!baseUrl)('asset cleanup recovery after process termination', () => {
    for (const phase of phases) {
      it(`keeps reassignment blocked after SIGKILL at ${phase}`, async () => {
        const name = `pss_crash_${randomBytes(6).toString('hex')}`
        const databaseUrl = new URL(baseUrl as string)
        const admin = new Client({ connectionString: databaseUrl.toString() })
        await admin.connect()
        await admin.query(`create database "${name}"`)
        databaseUrl.pathname = `/${name}`
        const barrier = Promise.withResolvers<{
          mediaId: string | number
          completedDeletes: number
        }>()
        const child = Bun.spawn([process.execPath, 'test', import.meta.path], {
          env: {
            ...process.env,
            PSS_CRASH_CHILD_DATABASE: databaseUrl.toString(),
            PSS_CRASH_CHILD_PHASE: phase,
          },
          ipc(message) {
            barrier.resolve(message)
          },
          stdout: 'pipe',
          stderr: 'pipe',
        })
        let restarted: BasePayload | undefined
        const failure = new Promise<never>((_, reject) => {
          const signal = AbortSignal.timeout(10_000)
          signal.addEventListener('abort', () =>
            reject(new Error('Child did not reach crash barrier.'))
          )
        })
        try {
          const { mediaId, completedDeletes } = await Promise.race([
            barrier.promise,
            failure,
            child.exited.then(async (code) => {
              throw new Error(`Crash worker exited early (${code}): ${await child.stderr.text()}`)
            }),
          ])
          expect(completedDeletes).toBe(phase === 'before-local-ack' ? 1 : 0)
          child.kill('SIGKILL')
          expect(await child.exited).toBe(137)

          const { payload, client, fixture } = await start(databaseUrl.toString(), false)
          restarted = payload
          const record = await payload.find({
            collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
            overrideAccess: true,
          })
          expect(record.docs).toHaveLength(1)
          expect(record.docs[0]?.lastError).toContain('outcome is unresolved')
          expect(record.docs[0]?.transactionId).toMatch(/^[a-f0-9-]{36}$/)
          await expect(
            payload.findByID({ collection: 'media', id: mediaId, disableErrors: true })
          ).resolves.toBeNull()
          await expect(
            retrySanityAssetCleanup({ payload, client, collectionSlugs: ['media'] })
          ).resolves.toMatchObject({ attempted: 0 })
          await expect(
            payload.create({
              collection: 'media',
              data: {},
              file: uploadFile(image, 'crash-same.png'),
            } as never)
          ).rejects.toThrow('Sanity cleanup for these bytes is unresolved')
          await expect(
            payload.create({
              collection: 'media',
              data: {},
              file: uploadFile(pngVariant(51), 'crash-unrelated.png'),
            } as never)
          ).resolves.toHaveProperty('id')
          expect(fixture.deleteAttempts).toHaveLength(0)
          if (phase === 'before-local-ack') {
            // The test transport independently observed the committed fixture mutation.
            // Production operators need the same positive evidence from Sanity.
            const outboxId = record.docs[0]?.id
            if (outboxId == null) throw new Error('Expected the unresolved outbox record.')
            await payload.delete({
              collection: SANITY_ASSET_CLEANUP_COLLECTION as never,
              id: outboxId,
              overrideAccess: true,
            })
            await expect(
              payload.create({
                collection: 'media',
                data: {},
                file: uploadFile(image, 'crash-recovered.png'),
              } as never)
            ).resolves.toHaveProperty('id')
          }
        } finally {
          if (child.exitCode == null) child.kill('SIGKILL')
          await child.exited
          await restarted?.destroy()
          const pool = (restarted?.db as { pool?: import('pg').Pool } | undefined)?.pool
          await pool?.end()
          await dropDatabase(admin, name)
          await admin.end()
        }
      })
    }
  })
}
