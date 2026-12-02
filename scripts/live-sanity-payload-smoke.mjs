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
const databaseURL = process.env.PAYLOAD_STORAGE_SANITY_TEST_DATABASE_URL?.trim()
if (!databaseURL) throw new Error('Run through scripts/with-ephemeral-postgres.mjs')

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

function file(label) {
  const name = `pss-live-${runId}-${label}.txt`
  const data = Buffer.from(`Synthetic Payload Sanity acceptance fixture ${runId} ${label}\n`)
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
    data: { alt: 'Synthetic live acceptance asset' },
    file: firstFile,
  })
  const originalAssetId = original.sanity?.asset?._id
  assert.equal(typeof originalAssetId, 'string')
  owned.set(originalAssetId, firstFile.name)
  console.log(
    JSON.stringify({ status: 'task-owned-asset-created', runId, assetId: originalAssetId })
  )
  const originalRemote = await sanity.getDocument(originalAssetId)
  assert.equal(originalRemote?.originalFilename, firstFile.name)

  const replacedFile = file('replacement')
  const replaced = await payload.update({
    collection: 'media',
    id: original.id,
    data: { alt: 'Replacement asset' },
    file: replacedFile,
  })
  const replacementAssetId = replaced.sanity?.asset?._id
  assert.equal(typeof replacementAssetId, 'string')
  assert.notEqual(replacementAssetId, originalAssetId)
  owned.set(replacementAssetId, replacedFile.name)
  console.log(
    JSON.stringify({ status: 'task-owned-replacement-created', runId, assetId: replacementAssetId })
  )
  assert.equal(await sanity.getDocument(originalAssetId), undefined)
  assert.equal((await sanity.getDocument(replacementAssetId))?.originalFilename, replacedFile.name)

  const articleOne = await payload.create({
    collection: 'articles',
    data: { title: 'reference one', cover: replaced.id },
  })
  const articleTwo = await payload.create({
    collection: 'articles',
    data: { title: 'reference two', cover: replaced.id },
  })
  await assert.rejects(payload.delete({ collection: 'media', id: replaced.id }))
  await payload.delete({ collection: 'articles', id: articleOne.id })
  await assert.rejects(payload.delete({ collection: 'media', id: replaced.id }))
  await payload.delete({ collection: 'articles', id: articleTwo.id })
  await payload.delete({ collection: 'media', id: replaced.id })
  assert.equal(await sanity.getDocument(replacementAssetId), undefined)

  const outbox = await payload.find({
    collection: 'sanity-storage-asset-cleanup',
    limit: 100,
    overrideAccess: true,
  })
  assert.equal(outbox.docs.length, 0)
  console.log(
    JSON.stringify({
      status: 'hosted-payload-postgres-sanity-lifecycle-passed',
      runId,
      lifecycle: [
        'upload',
        'fresh asset read',
        'replacement',
        'old asset cleanup',
        'shared Payload references',
        'last-reference deletion',
        'remote cleanup',
        'empty outbox',
      ],
      taskOwnedAssets: owned.size,
      remainingOutbox: outbox.docs.length,
    })
  )
} finally {
  if (initialized) {
    await payload.destroy()
    const db = payload.db
    await db.destroy?.()
    await db.pool?.end()
  }
  for (const [assetId, filename] of owned) {
    try {
      const current = await sanity.getDocument(assetId)
      if (current && current.originalFilename === filename) {
        await sanity.delete(assetId, { visibility: 'sync' })
      }
    } catch {
      // Preserve an uncertain remote outcome rather than broadening cleanup.
    }
  }
}
