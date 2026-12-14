import { afterAll, describe, expect, it } from 'bun:test'
import { createHash, randomBytes } from 'node:crypto'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { BasePayload, buildConfig } from 'payload'
import { Client } from 'pg'
import { retrySanityAssetCleanup } from '../../src/payload/lifecycle/assetCleanup'
import { SANITY_ASSET_CLEANUP_COLLECTION } from '../../src/payload/lifecycle/assetCleanup/collection'
import { sanityStorage } from '../../src/payload/plugin'
import { createSanityClient } from '../../src/sanity/client'
import { dropDatabase } from '../helpers/dropDatabase'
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
      await dropDatabase(admin, database)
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

    // Simulate process loss before the post-commit callback can read its work: the committed
    // Payload deletion and durable outbox row survive, and a later reconciliation completes it.
    const interruptedBytes = pngVariant(56)
    const interruptedHash = createHash('sha1').update(interruptedBytes).digest('hex')
    const interruptedAsset = await payload.create({
      collection: 'media',
      data: { label: 'post-commit interruption' },
      file: uploadFile(interruptedBytes, 'post-commit-interruption.png'),
    } as never)
    const originalFind = payload.find.bind(payload)
    const mutablePayload = payload as unknown as {
      find: typeof payload.find
    }
    let failPostCommitLookup = true
    mutablePayload.find = ((args: Parameters<typeof payload.find>[0]) => {
      if (
        failPostCommitLookup &&
        args.collection === SANITY_ASSET_CLEANUP_COLLECTION &&
        args.req == null
      ) {
        failPostCommitLookup = false
        throw new Error('simulated process interruption before outbox read')
      }
      return originalFind(args)
    }) as typeof payload.find
    await expect(
      payload.delete({ collection: 'media', id: interruptedAsset.id } as never)
    ).rejects.toThrow(
      'Payload changes were committed, but Sanity asset cleanup could not be confirmed'
    )
    mutablePayload.find = originalFind
    await expect(
      payload.findByID({ collection: 'media', id: interruptedAsset.id, disableErrors: true })
    ).resolves.toBeNull()
    expect(fixture.assets.has(interruptedHash)).toBe(true)
    const interruptedRetry = await retrySanityAssetCleanup({
      payload,
      client: retryClient,
      collectionSlugs: ['media', 'archive', 'editorial'],
    })
    expect(interruptedRetry).toMatchObject({ attempted: 1, deleted: 1, failed: 0 })
    expect(fixture.assets.has(interruptedHash)).toBe(false)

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

    // Hold cleanup when its Sanity mutation is submitted, then make an independent upload of the
    // same bytes contend on the PostgreSQL hash lock. This deterministically exercises the
    // delete/recreate interleaving across separate database transactions.
    const sharedRaceBytes = pngVariant(53)
    const sharedRaceReplacement = pngVariant(54)
    const sharedRaceHash = createHash('sha1').update(sharedRaceBytes).digest('hex')
    let sharedRaceAssociationId: string | number | undefined
    const sharedRaceOwner = await payload.create({
      collection: 'media',
      data: { label: 'deduplication race owner' },
      file: uploadFile(sharedRaceBytes, 'deduplication-race-owner.png'),
    } as never)

    let markReferenceQueryStarted!: () => void
    let releaseReferenceQuery!: () => void
    const referenceQueryStarted = new Promise<void>((resolve) => {
      markReferenceQueryStarted = resolve
    })
    const referenceQueryGate = new Promise<void>((resolve) => {
      releaseReferenceQuery = resolve
    })
    fixture.beforeDelete = async () => {
      markReferenceQueryStarted()
      await referenceQueryGate
      return undefined
    }

    const replacingRaceOwner = payload.update({
      collection: 'media',
      id: sharedRaceOwner.id,
      data: { label: 'deduplication race replaced' },
      file: uploadFile(sharedRaceReplacement, 'deduplication-race-replacement.png'),
    } as never)

    const raceObserver = new Client({ connectionString: databaseUrl.toString() })
    await raceObserver.connect()
    try {
      await Promise.race([
        referenceQueryStarted,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Sanity reference barrier timed out')), 5_000)
        ),
      ])

      const concurrentAssociation = payload.create({
        collection: 'archive',
        data: { label: 'deduplication race association' },
        file: uploadFile(sharedRaceBytes, 'deduplication-race-shared.png'),
      } as never)

      const waitForLock = async () => {
        const deadline = Date.now() + 5_000
        while (Date.now() < deadline) {
          const result = await raceObserver.query<{ waiters: number }>(
            "select count(*)::int as waiters from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'"
          )
          if ((result.rows[0]?.waiters ?? 0) > 0) return
          await new Promise((resolve) => setTimeout(resolve, 10))
        }
        throw new Error('Concurrent upload did not wait for the asset cleanup lock')
      }

      await waitForLock()
      releaseReferenceQuery()
      const [, reassociatedMedia] = await Promise.all([replacingRaceOwner, concurrentAssociation])
      sharedRaceAssociationId = reassociatedMedia.id
      expect(reassociatedMedia.sanity?.asset?._id).toBe(`image-${sharedRaceHash}-1x1-png`)
    } finally {
      releaseReferenceQuery()
      fixture.beforeDelete = undefined
      await raceObserver.end()
    }

    expect(fixture.assets.has(sharedRaceHash)).toBe(true)

    // Two independent reconcilers may select the same durable row. PostgreSQL's advisory lock
    // serializes the remote delete so only one Sanity mutation is issued.
    const concurrentRetryBytes = pngVariant(55)
    const concurrentRetryMedia = await payload.create({
      collection: 'media',
      data: { label: 'concurrent reconcile' },
      file: uploadFile(concurrentRetryBytes, 'concurrent-reconcile.png'),
    } as never)
    const deleteAttemptsBeforeRetry = fixture.deleteAttempts.filter(
      (id) => id === concurrentRetryMedia.sanity?.asset?._id
    ).length
    fixture.failNextDelete = true
    await expect(
      payload.delete({ collection: 'media', id: concurrentRetryMedia.id } as never)
    ).rejects.toThrow('Payload changes were committed, but Sanity asset cleanup is incomplete')

    let markRetryQueryStarted!: () => void
    let releaseRetryQuery!: () => void
    const retryQueryStarted = new Promise<void>((resolve) => {
      markRetryQueryStarted = resolve
    })
    const retryQueryGate = new Promise<void>((resolve) => {
      releaseRetryQuery = resolve
    })
    fixture.beforeReferenceQuery = async () => {
      markRetryQueryStarted()
      await retryQueryGate
    }
    const retryObserver = new Client({ connectionString: databaseUrl.toString() })
    await retryObserver.connect()
    const concurrentRetryClient = createSanityClient({
      projectId: 'demo',
      dataset: 'production',
      token: 'synthetic-fixture-token',
      resolveFetch: fixture.resolveFetch,
    })
    try {
      const firstReconcile = retrySanityAssetCleanup({
        payload,
        client: concurrentRetryClient,
        collectionSlugs: ['media', 'archive', 'editorial'],
      })
      await Promise.race([
        retryQueryStarted,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Reconcile reference barrier timed out')), 5_000)
        ),
      ])
      const secondReconcile = retrySanityAssetCleanup({
        payload,
        client: concurrentRetryClient,
        collectionSlugs: ['media', 'archive', 'editorial'],
      })
      const waitForRetryLock = async () => {
        const deadline = Date.now() + 5_000
        while (Date.now() < deadline) {
          const result = await retryObserver.query<{ waiters: number }>(
            "select count(*)::int as waiters from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'"
          )
          if ((result.rows[0]?.waiters ?? 0) > 0) return
          await new Promise((resolve) => setTimeout(resolve, 10))
        }
        throw new Error('Second reconcile did not wait for the asset lock')
      }
      await waitForRetryLock()
      releaseRetryQuery()
      await Promise.all([firstReconcile, secondReconcile])
    } finally {
      releaseRetryQuery()
      fixture.beforeReferenceQuery = undefined
      await retryObserver.end()
    }
    expect(
      fixture.deleteAttempts.filter((id) => id === concurrentRetryMedia.sanity?.asset?._id)
    ).toHaveLength(deleteAttemptsBeforeRetry + 1)

    // pg emits an error on an idle checked-out client when its backend is killed.
    // Keep this test process alive to observe what a different transaction can commit.
    const faultPool = (payload.db as unknown as { pool: import('pg').Pool }).pool
    const observedClients = new WeakSet<object>()
    faultPool.on('acquire', (client) => {
      if (observedClients.has(client)) return
      observedClients.add(client)
      client.on('error', () => undefined)
    })
    const uncertainBytes = pngVariant(58)
    const uncertainHash = createHash('sha1').update(uncertainBytes).digest('hex')
    const uncertainMedia = await payload.create({
      collection: 'media',
      data: { label: 'uncertain deletion' },
      file: uploadFile(uncertainBytes, 'uncertain.png'),
    } as never)
    const submitted = Promise.withResolvers<void>()
    const releaseDelete = Promise.withResolvers<void>()
    fixture.beforeDelete = async () => {
      submitted.resolve()
      await releaseDelete.promise
      fixture.assets.delete(uncertainHash)
      return Response.json({ message: 'acknowledgement lost' }, { status: 503 })
    }
    const interruptedDelete = payload.delete({
      collection: 'media',
      id: uncertainMedia.id,
    } as never)
    const interruptedOutcome = interruptedDelete.then(
      () => undefined,
      (error: unknown) => error
    )
    const observer = new Client({ connectionString: databaseUrl.toString() })
    await observer.connect()
    try {
      await Promise.race([
        submitted.promise,
        Bun.sleep(5_000).then(() => {
          throw new Error('Deletion submission barrier timed out')
        }),
      ])
      const holders = await observer.query<{ pid: number }>(
        "select distinct l.pid from pg_locks l join pg_stat_activity a using (pid) where l.locktype = 'advisory' and l.granted and a.datname = current_database()"
      )
      expect(holders.rows).toHaveLength(1)
      await observer.query('select pg_terminate_backend($1, 2000)', [holders.rows[0]?.pid])
      await expect(
        payload.create({
          collection: 'archive',
          data: { label: 'must not associate' },
          select: { sanity: false, poster: false },
          file: uploadFile(uncertainBytes, 'reused-while-uncertain.png'),
        } as never)
      ).rejects.toThrow('Sanity cleanup for these bytes is unresolved')
      const unrelated = await payload.create({
        collection: 'archive',
        data: { label: 'unrelated upload' },
        file: uploadFile(pngVariant(57), 'unrelated.png'),
      } as never)
      expect(unrelated.sanity?.asset?._id).toBeTruthy()
    } finally {
      releaseDelete.resolve()
      await observer.end()
      expect(await interruptedOutcome).toBeInstanceOf(Error)
    }
    await retrySanityAssetCleanup({
      payload,
      client: retryClient,
      collectionSlugs: ['media', 'archive', 'editorial'],
    })
    await expect(
      payload.create({
        collection: 'archive',
        data: { label: 'still blocked' },
        file: uploadFile(uncertainBytes, 'reused-after-unknown-outcome.png'),
      } as never)
    ).rejects.toThrow('Sanity cleanup for these bytes is unresolved')

    // Missing generated cleanup DDL must fail closed instead of committing a media deletion.
    if (sharedRaceAssociationId == null) throw new Error('Race association was not created')
    const schemaClient = new Client({ connectionString: databaseUrl.toString() })
    await schemaClient.connect()
    const outboxTables = await schemaClient.query<{ table_schema: string; table_name: string }>(
      "select table_schema, table_name from information_schema.tables where table_schema = current_schema() and table_name = 'sanity_storage_asset_cleanup'"
    )
    const outboxTable = outboxTables.rows[0]
    if (!outboxTable) throw new Error('Payload cleanup collection table was not generated')
    const quoteIdentifier = (value: string) => `"${value.replaceAll('"', '""')}"`
    const schemaName = quoteIdentifier(outboxTable.table_schema)
    const tableName = quoteIdentifier(outboxTable.table_name)
    const pausedName = `${outboxTable.table_name}_paused`
    try {
      await schemaClient.query(
        `alter table ${schemaName}.${tableName} rename to ${quoteIdentifier(pausedName)}`
      )
      await expect(
        payload.delete({ collection: 'archive', id: sharedRaceAssociationId } as never)
      ).rejects.toThrow('Sanity asset cleanup state is missing or incompatible')
    } finally {
      await schemaClient.query(
        `alter table ${schemaName}.${quoteIdentifier(pausedName)} rename to ${tableName}`
      )
      await schemaClient.end()
    }
    await expect(
      payload.findByID({ collection: 'archive', id: sharedRaceAssociationId })
    ).resolves.toMatchObject({ sanity: { asset: { _id: `image-${sharedRaceHash}-1x1-png` } } })
    expect(fixture.assets.has(sharedRaceHash)).toBe(true)
  }, 60_000)
})
