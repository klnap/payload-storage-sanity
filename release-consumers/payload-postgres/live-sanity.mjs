import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createClient } from '@sanity/client'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { BasePayload, buildConfig } from 'payload'
import { sanityStorage } from '@klnap/payload-storage-sanity'

const required = ['SANITY_PROJECT_ID', 'SANITY_DATASET', 'SANITY_API_TOKEN']
for (const name of required) {
  if (!process.env[name]?.trim()) throw new Error(`${name} is required`)
}
const databaseURL = process.env.PSS_POSTGRES_CONSUMER_DATABASE_URL?.trim()
if (!databaseURL) throw new Error('PSS_POSTGRES_CONSUMER_DATABASE_URL is required')

const projectId = process.env.SANITY_PROJECT_ID
const dataset = process.env.SANITY_DATASET
const token = process.env.SANITY_API_TOKEN
const apiVersion = process.env.SANITY_API_VERSION ?? '2026-01-01'
const runId = randomUUID()
const sanity = createClient({
  projectId,
  dataset,
  token,
  apiVersion,
  useCdn: false,
  perspective: 'raw',
})
const payload = new BasePayload()
const owned = new Map()
let initialized = false
const unresolvedCleanup = []

function file(label) {
  const name = `pss-packed-${runId}-${label}.txt`
  const data = Buffer.from(`Synthetic exact-package acceptance fixture ${runId} ${label}\n`)
  return { name, data, mimetype: 'text/plain', size: data.length }
}

try {
  await payload.init({
    config: await buildConfig({
      secret: `fixture-${runId}-not-for-production`,
      db: postgresAdapter({ push: true, pool: { connectionString: databaseURL, max: 5 } }),
      collections: [
        {
          slug: 'media',
          upload: true,
          access: { create: () => true, read: () => true, update: () => true, delete: () => true },
          fields: [{ name: 'alt', type: 'text' }],
        },
        {
          slug: 'articles',
          access: { create: () => true, read: () => true, update: () => true, delete: () => true },
          fields: [
            { name: 'title', type: 'text' },
            { name: 'cover', type: 'relationship', relationTo: 'media' },
          ],
        },
      ],
      plugins: [
        sanityStorage({
          projectId,
          dataset,
          token,
          apiVersion,
          collections: { media: true },
          deleteSanityAssets: true,
        }),
      ],
    }),
  })
  initialized = true

  const firstFile = file('original')
  const original = await payload.create({
    collection: 'media',
    data: { alt: 'Synthetic exact-package acceptance asset' },
    file: firstFile,
  })
  const originalAssetId = original.sanity?.asset?._id
  assert.equal(typeof originalAssetId, 'string')
  owned.set(originalAssetId, firstFile.name)
  assert.equal((await sanity.getDocument(originalAssetId))?.originalFilename, firstFile.name)

  const replacementFile = file('replacement')
  const replaced = await payload.update({
    collection: 'media',
    id: original.id,
    data: { alt: 'Synthetic replacement asset' },
    file: replacementFile,
  })
  const replacementAssetId = replaced.sanity?.asset?._id
  assert.equal(typeof replacementAssetId, 'string')
  assert.notEqual(replacementAssetId, originalAssetId)
  owned.set(replacementAssetId, replacementFile.name)
  assert.equal(await sanity.getDocument(originalAssetId), undefined)
  assert.equal(
    (await sanity.getDocument(replacementAssetId))?.originalFilename,
    replacementFile.name
  )

  const firstArticle = await payload.create({
    collection: 'articles',
    data: { title: 'Synthetic reference one', cover: replaced.id },
  })
  const secondArticle = await payload.create({
    collection: 'articles',
    data: { title: 'Synthetic reference two', cover: replaced.id },
  })
  await assert.rejects(payload.delete({ collection: 'media', id: replaced.id }))
  await payload.delete({ collection: 'articles', id: firstArticle.id })
  await assert.rejects(payload.delete({ collection: 'media', id: replaced.id }))
  await payload.delete({ collection: 'articles', id: secondArticle.id })
  await payload.delete({ collection: 'media', id: replaced.id })
  assert.equal(await sanity.getDocument(replacementAssetId), undefined)

  const outbox = await payload.find({
    collection: 'sanity-storage-asset-cleanup',
    limit: 100,
    overrideAccess: true,
  })
  assert.equal(outbox.docs.length, 0)
  process.stdout.write(
    `${JSON.stringify({
      status: 'exact-packed-payload-postgres-hosted-sanity-lifecycle-passed',
      runId,
      lifecycle: ['upload', 'read', 'replacement', 'shared references', 'post-commit deletion'],
      taskOwnedAssets: owned.size,
      remainingOutbox: outbox.docs.length,
    })}\n`
  )
} finally {
  try {
    if (initialized) {
      await payload.destroy()
      const db = payload.db
      await db.destroy?.()
      await db.pool?.end()
    }
  } finally {
    for (const [assetId, filename] of owned) {
      try {
        const current = await sanity.getDocument(assetId)
        if (current && current.originalFilename !== filename) {
          process.stderr.write(
            `${JSON.stringify({ status: 'task-owned-asset-identity-changed', runId, assetId })}\n`
          )
          unresolvedCleanup.push(assetId)
        } else if (current) {
          await sanity.delete(assetId, { visibility: 'sync' })
        }
      } catch {
        // Do not widen cleanup when the remote outcome is uncertain.
        process.stderr.write(
          `${JSON.stringify({ status: 'task-owned-asset-cleanup-unresolved', runId, assetId })}\n`
        )
        unresolvedCleanup.push(assetId)
      }
    }
  }
}

if (unresolvedCleanup.length > 0) {
  throw new Error(
    `Could not confirm cleanup for ${unresolvedCleanup.length} task-owned Sanity asset(s).`
  )
}
