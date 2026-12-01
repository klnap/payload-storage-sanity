import { afterAll, describe, expect, it } from 'bun:test'
import { createHash, randomBytes } from 'node:crypto'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { BasePayload, buildConfig } from 'payload'
import { Client } from 'pg'
import { createSanityClient } from '../../src/sanity/client'
import { retrySanityAssetCleanup } from '../../src/payload/lifecycle/assetCleanup'
import { sanityStorage } from '../../src/payload/plugin'
import { createSanityFixture, png, pngVariant, uploadFile } from '../helpers/sanityFixture'

const baseUrl = process.env.PAYLOAD_STORAGE_SANITY_TEST_DATABASE_URL?.trim()
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = 'true'

describe.skipIf(!baseUrl)('asset lifecycle with PostgreSQL and stateful Sanity fixture', () => {
  const createdDatabases: string[] = []
  let payload: BasePayload | undefined

  afterAll(async () => {
    await (payload?.db as unknown as { destroy?: () => Promise<void> } | undefined)?.destroy?.()
    await (
      payload?.db as unknown as { pool?: { end: () => Promise<void> } } | undefined
    )?.pool?.end()

    if (createdDatabases.length === 0) return
    const adminUrl = new URL(baseUrl as string)
    adminUrl.pathname = '/postgres'
    const admin = new Client({ connectionString: adminUrl.toString() })
    await admin.connect()
    for (const database of createdDatabases) {
      await admin.query(`drop database if exists "${database}" with (force)`)
    }
    await admin.end()
  })

  it('cleans up only unreferenced assets through dedupe, replacement, deletion, rollback, and upload failures', async () => {
    const databaseName = `pss_lifecycle_${randomBytes(6).toString('hex')}`
    const adminUrl = new URL(baseUrl as string)
    adminUrl.pathname = '/postgres'
    const admin = new Client({ connectionString: adminUrl.toString() })
    await admin.connect()
    await admin.query(`create database "${databaseName}"`)
    await admin.end()
    createdDatabases.push(databaseName)

    const databaseUrl = new URL(baseUrl as string)
    databaseUrl.pathname = `/${databaseName}`
    const fixture = createSanityFixture()
    let failEditorialRestoreAfterChange = false
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'production',
      token: 'synthetic-fixture-token',
      collections: {
        media: true,
        archive: { preventDeleteWhenReferenced: false },
        editorial: true,
      },
      resolveFetch: fixture.resolveFetch,
    })
    const config = plugin({
      secret: `lifecycle-${randomBytes(8).toString('hex')}`,
      serverURL: 'http://asset-lifecycle.test',
      collections: [
        {
          slug: 'media',
          upload: { disableLocalStorage: true },
          fields: [{ name: 'label', type: 'text' }],
        },
        {
          slug: 'archive',
          upload: { disableLocalStorage: true },
          fields: [{ name: 'label', type: 'text' }],
        },
        {
          slug: 'editorial',
          upload: { disableLocalStorage: true },
          versions: { drafts: true },
          hooks: {
            afterChange: [
              ({ req }) => {
                if (failEditorialRestoreAfterChange && req.context.isRestoringVersion) {
                  throw new Error('fixture restore afterChange failure')
                }
              },
            ],
          },
          fields: [
            { name: 'label', type: 'text' },
            { name: 'relatedMedia', type: 'relationship', relationTo: 'media' },
          ],
        },
      ],
      db: postgresAdapter({
        idType: 'uuid',
        pool: { connectionString: databaseUrl.toString() },
        push: true,
      }),
    } as never)

    payload = new BasePayload()
    await payload.init({ config: await buildConfig(config as never) })
    const db = payload.db as unknown as {
      beginTransaction: () => Promise<string | number | null>
      rollbackTransaction: (id: string | number) => Promise<void>
    }

    const original = await payload.create({
      collection: 'media',
      data: { label: 'original' },
      file: uploadFile(png, 'original.png'),
    } as never)
    await payload.update({
      collection: 'media',
      id: original.id,
      data: {
        focalX: 42,
        focalY: 58,
        poster: {
          sanity: {
            asset: { _id: 'image-old-poster', url: 'https://cdn.sanity.io/old-poster.jpg' },
          },
          timestamp: 3.25,
        },
      },
      overrideAccess: true,
    } as never)
    const shared = await payload.create({
      collection: 'archive',
      data: { label: 'shared' },
      file: uploadFile(png, 'shared.png'),
    } as never)
    const originalAssetId = original.sanity?.asset?._id
    expect(originalAssetId).toMatch(/^image-[a-f0-9]{40}-1x1-png$/)
    expect(shared.sanity?.asset?._id).toBe(originalAssetId)
    expect(original.sanity?.asset?.metadata?.dimensions).toMatchObject({ width: 1, height: 1 })
    expect(fixture.assets.size).toBe(1)

    const replacementBytes = pngVariant(42)
    const replaced = await payload.update({
      collection: 'media',
      id: original.id,
      data: { label: 'replaced' },
      file: uploadFile(replacementBytes, 'replacement.png'),
    } as never)
    const replacementAssetId = replaced.sanity?.asset?._id
    expect(replacementAssetId).not.toBe(originalAssetId)
    expect(replaced.poster?.sanity?.asset?._id).not.toBe('image-old-poster')
    expect(fixture.assets.has(createHash('sha1').update(png).digest('hex'))).toBe(true)
    expect(fixture.assets.has(createHash('sha1').update(replacementBytes).digest('hex'))).toBe(true)

    const failedReplacementBytes = pngVariant(46)
    fixture.failNextUploadBeforeStore = true
    await expect(
      payload.update({
        collection: 'media',
        id: original.id,
        data: { label: 'failed replacement' },
        file: uploadFile(failedReplacementBytes, 'failed-replacement.png'),
      } as never)
    ).rejects.toThrow()
    await expect(payload.findByID({ collection: 'media', id: original.id })).resolves.toMatchObject(
      {
        sanity: { asset: { _id: replacementAssetId } },
      }
    )
    expect(fixture.assets.size).toBe(2)

    const transactionID = await db.beginTransaction()
    if (transactionID == null) throw new Error('PostgreSQL transaction unavailable')
    await payload.delete({
      collection: 'media',
      id: original.id,
      req: { transactionID },
    } as never)
    await db.rollbackTransaction(transactionID)
    await expect(payload.findByID({ collection: 'media', id: original.id })).resolves.toMatchObject(
      {
        sanity: { asset: { _id: replacementAssetId } },
      }
    )
    expect(fixture.assets.size).toBe(2)

    await payload.delete({ collection: 'archive', id: shared.id } as never)
    await payload.delete({ collection: 'media', id: original.id } as never)
    expect(await payload.count({ collection: 'media' })).toMatchObject({ totalDocs: 0 })
    expect(await payload.count({ collection: 'archive' })).toMatchObject({ totalDocs: 0 })
    expect(fixture.assets.size).toBe(0)
    expect(fixture.deleteAttempts).toContain(originalAssetId)
    expect(fixture.deleteAttempts).toContain(replacementAssetId)

    const beforeFailedUploadCount = await payload.count({ collection: 'media' })
    const notStoredBytes = pngVariant(43)
    fixture.failNextUploadBeforeStore = true
    await expect(
      payload.create({
        collection: 'media',
        data: { label: 'failed-before-store' },
        file: uploadFile(notStoredBytes, 'not-stored.png'),
      } as never)
    ).rejects.toThrow()
    expect(await payload.count({ collection: 'media' })).toMatchObject({
      totalDocs: beforeFailedUploadCount.totalDocs,
    })

    const lostResponseBytes = pngVariant(44)
    fixture.failNextUploadAfterStore = true
    await expect(
      payload.create({
        collection: 'media',
        data: { label: 'lost-response' },
        file: uploadFile(lostResponseBytes, 'lost-response.png'),
      } as never)
    ).rejects.toThrow()
    expect(fixture.assets.has(createHash('sha1').update(lostResponseBytes).digest('hex'))).toBe(
      true
    )
    expect(await payload.count({ collection: 'media' })).toMatchObject({ totalDocs: 0 })

    const persistenceFailureBytes = pngVariant(45)
    fixture.failNextMutation = true
    await expect(
      payload.create({
        collection: 'media',
        data: { label: 'folder-mutation-failure' },
        file: uploadFile(persistenceFailureBytes, 'folder-failure.png'),
      } as never)
    ).rejects.toThrow()
    expect(
      fixture.assets.has(createHash('sha1').update(persistenceFailureBytes).digest('hex'))
    ).toBe(true)
    expect(await payload.count({ collection: 'media' })).toMatchObject({ totalDocs: 0 })
    const cleanupAttemptsBeforeFailedUploads = [...fixture.deleteAttempts]
    expect(cleanupAttemptsBeforeFailedUploads).toHaveLength(2)

    const retryBytes = pngVariant(48)
    const retryAsset = await payload.create({
      collection: 'media',
      data: { label: 'retry cleanup' },
      file: uploadFile(retryBytes, 'retry-cleanup.png'),
    } as never)
    const retryAssetId = retryAsset.sanity?.asset?._id
    fixture.failNextDelete = true
    await expect(
      payload.delete({ collection: 'media', id: retryAsset.id } as never)
    ).rejects.toThrow('Payload changes were committed, but Sanity asset cleanup is incomplete')
    await expect(
      payload.findByID({ collection: 'media', id: retryAsset.id, disableErrors: true })
    ).resolves.toBeNull()
    expect(fixture.assets.has(createHash('sha1').update(retryBytes).digest('hex'))).toBe(true)
    const retryClient = createSanityClient({
      projectId: 'demo',
      dataset: 'production',
      token: 'synthetic-fixture-token',
      resolveFetch: fixture.resolveFetch,
    })
    const retryReport = await retrySanityAssetCleanup({
      payload,
      client: retryClient,
      collectionSlugs: ['media', 'archive', 'editorial'],
    })
    expect(retryReport).toMatchObject({ attempted: 1, deleted: 1, failed: 0 })
    expect(fixture.assets.has(createHash('sha1').update(retryBytes).digest('hex'))).toBe(false)
    expect(fixture.deleteAttempts).toContain(retryAssetId)

    const seedPosterAsset = (bytes: Buffer, revision: string) => {
      const hash = createHash('sha1').update(bytes).digest('hex')
      const assetId = `image-${hash}-1x1-png`
      const filename = `${hash}-1x1.png`
      const url = `https://cdn.sanity.io/images/demo/production/${filename}`
      fixture.assets.set(hash, {
        _id: assetId,
        _type: 'sanity.imageAsset',
        _rev: revision,
        _createdAt: new Date(0).toISOString(),
        _updatedAt: new Date(0).toISOString(),
        assetId: hash.slice(0, 12),
        extension: 'png',
        mimeType: 'image/png',
        path: `images/demo/production/${filename}`,
        sha1hash: hash,
        size: bytes.length,
        url,
        metadata: {
          dimensions: {
            _type: 'sanity.imageDimensions',
            width: 1,
            height: 1,
            aspectRatio: 1,
          },
        },
      })
      fixture.bytes.set(hash, bytes)
      return { assetId, hash, url }
    }
    const firstPosterBytes = pngVariant(46)
    const firstPoster = seedPosterAsset(firstPosterBytes, 'first-poster-revision')
    const secondPosterBytes = pngVariant(49)
    const secondPoster = seedPosterAsset(secondPosterBytes, 'second-poster-revision')
    const posterOwner = await payload.create({
      collection: 'media',
      data: { label: 'poster lifecycle' },
      file: uploadFile(pngVariant(45), 'poster-lifecycle.png'),
    } as never)
    await payload.update({
      collection: 'media',
      id: posterOwner.id,
      data: {
        poster: {
          sanity: { asset: { _id: firstPoster.assetId, url: firstPoster.url } },
          timestamp: 2,
        },
      },
      overrideAccess: true,
    } as never)
    await payload.update({
      collection: 'media',
      id: posterOwner.id,
      data: {
        poster: {
          sanity: { asset: { _id: secondPoster.assetId, url: secondPoster.url } },
          timestamp: 3,
        },
      },
      overrideAccess: true,
    } as never)
    expect(fixture.deleteAttempts).toContain(firstPoster.assetId)
    expect(fixture.assets.has(firstPoster.hash)).toBe(false)
    expect(fixture.assets.has(secondPoster.hash)).toBe(true)

    const referencedMediaBytes = pngVariant(47)
    const referencedMedia = await payload.create({
      collection: 'media',
      data: { label: 'historically referenced' },
      file: uploadFile(referencedMediaBytes, 'historically-referenced.png'),
    } as never)
    const referencedMediaAssetId = referencedMedia.sanity?.asset?._id
    const editorial = await payload.create({
      collection: 'editorial',
      data: { label: 'editorial', relatedMedia: referencedMedia.id },
      file: uploadFile(png, 'editorial.png'),
      draft: false,
    } as never)
    const poster = {
      sanity: { asset: { _id: 'image-editorial-poster', url: 'https://cdn.sanity.io/poster.jpg' } },
      timestamp: 3.25,
    }
    await payload.update({
      collection: 'editorial',
      id: editorial.id,
      data: {
        focalX: 42,
        focalY: 58,
        poster,
      },
      overrideAccess: true,
      draft: false,
    } as never)
    const posterVersionResult = await payload.findVersions({
      collection: 'editorial',
      where: { 'version.relatedMedia': { equals: referencedMedia.id } },
      limit: 100,
      overrideAccess: true,
    } as never)
    const posterVersion = posterVersionResult.docs.find(
      ({ version }) => version.poster?.sanity?.asset?._id === 'image-editorial-poster'
    )
    expect(posterVersion?.id).toBeTruthy()
    const historicalSanityAssetId = posterVersion?.version?.sanity?.asset?._id
    expect(historicalSanityAssetId).toBeTruthy()

    await payload.update({
      collection: 'editorial',
      id: editorial.id,
      data: { relatedMedia: null },
      overrideAccess: true,
      draft: false,
    } as never)
    const draft = await payload.update({
      collection: 'editorial',
      id: editorial.id,
      data: { label: 'editorial draft' },
      draft: true,
      overrideAccess: true,
    } as never)
    expect(draft).toMatchObject({
      focalX: 42,
      focalY: 58,
      poster,
    })
    const versions = await payload.findVersions({
      collection: 'editorial',
      where: { parent: { equals: editorial.id } },
      limit: 100,
      overrideAccess: true,
    } as never)
    const posterVersions = versions.docs as Array<{
      version?: {
        metadata?: {
          poster?: { asset?: { _id?: string } }
        }
      }
    }>
    expect(
      posterVersions.some(
        ({ version }) => version?.poster?.sanity?.asset?._id === 'image-editorial-poster'
      )
    ).toBe(true)

    await expect(
      payload.delete({ collection: 'media', id: referencedMedia.id } as never)
    ).rejects.toThrow()
    expect(fixture.assets.has(createHash('sha1').update(referencedMediaBytes).digest('hex'))).toBe(
      true
    )
    expect(fixture.deleteAttempts).not.toContain(referencedMediaAssetId)

    failEditorialRestoreAfterChange = true
    await expect(
      payload.restoreVersion({
        collection: 'editorial',
        id: posterVersion?.id,
        overrideAccess: true,
        draft: false,
      } as never)
    ).rejects.toThrow('fixture restore afterChange failure')
    failEditorialRestoreAfterChange = false
    await expect(
      payload.findByID({
        collection: 'editorial',
        id: editorial.id,
        depth: 0,
        draft: false,
      } as never)
    ).resolves.toMatchObject({
      relatedMedia: null,
      poster: { sanity: { asset: { _id: 'image-editorial-poster' } } },
      sanity: { asset: { _id: editorial.sanity?.asset?._id } },
    })

    await payload.restoreVersion({
      collection: 'editorial',
      id: posterVersion?.id,
      overrideAccess: true,
      draft: false,
    } as never)
    await expect(
      payload.findByID({
        collection: 'editorial',
        id: editorial.id,
        depth: 0,
        draft: false,
      } as never)
    ).resolves.toMatchObject({
      relatedMedia: referencedMedia.id,
      sanity: { asset: { _id: historicalSanityAssetId } },
      focalX: 42,
      focalY: 58,
      poster: {
        sanity: { asset: { _id: 'image-editorial-poster' } },
        timestamp: 3.25,
      },
    })

    const versionedEditorialBytes = pngVariant(52)
    const cleanupAttemptsBeforeVersionedReplace = [...fixture.deleteAttempts]
    const versionedEditorial = await payload.update({
      collection: 'editorial',
      id: editorial.id,
      data: { label: 'versioned asset replacement' },
      file: uploadFile(versionedEditorialBytes, 'versioned-editorial-replacement.png'),
      draft: false,
    } as never)
    expect(versionedEditorial.sanity?.asset?._id).not.toBe(historicalSanityAssetId)
    expect(fixture.assets.has(createHash('sha1').update(png).digest('hex'))).toBe(true)
    expect(fixture.deleteAttempts).toEqual(cleanupAttemptsBeforeVersionedReplace)
    const retainedHistoricalVersions = await payload.findVersions({
      collection: 'editorial',
      where: {
        and: [
          { parent: { equals: editorial.id } },
          { 'version.sanity.asset._id': { equals: historicalSanityAssetId } },
        ],
      },
      limit: 100,
      overrideAccess: true,
    } as never)
    expect(retainedHistoricalVersions.docs.length).toBeGreaterThan(0)
  }, 60_000)
})
