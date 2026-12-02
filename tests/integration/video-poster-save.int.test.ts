import { afterAll, describe, expect, test } from 'bun:test'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { BasePayload, buildConfig } from 'payload'
import { Client } from 'pg'
import { POSTER_DRAFT_FIELD } from '@/core/contracts'
import { getSanityAssetId } from '@/sanity/assets'
import { sanityStorage } from '../../src/payload/plugin'

const baseUrl = process.env.PAYLOAD_STORAGE_SANITY_TEST_DATABASE_URL?.trim()
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = 'true'

describe.skipIf(!baseUrl)('save a video and its draft poster', () => {
  let payload: BasePayload | undefined
  let database: string | undefined
  const uploads: { kind: string; bytes: Buffer }[] = []
  const uploadedFiles = new Map<string, Record<string, unknown>>()
  let rejectPoster = false
  const clip = readFileSync(new URL('../fixtures/generated-video-poster.mp4', import.meta.url))
  const jpeg = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex')

  const admin = async () => {
    const url = new URL(baseUrl as string)
    url.pathname = '/postgres'
    const client = new Client({ connectionString: url.toString() })
    await client.connect()
    return client
  }

  afterAll(async () => {
    await (payload?.db as unknown as { destroy?: () => Promise<void> } | undefined)?.destroy?.()
    await (
      payload?.db as unknown as { pool?: { end: () => Promise<void> } } | undefined
    )?.pool?.end()
    if (!database) return
    const client = await admin()
    try {
      await client.query(`drop database if exists "${database}" with (force)`)
    } finally {
      await client.end()
    }
  })

  test('keeps original bytes, saves the first poster with create, and retries poster-only edits', async () => {
    database = `pss_video_poster_${randomBytes(6).toString('hex')}`
    const client = await admin()
    try {
      await client.query(`create database "${database}"`)
    } finally {
      await client.end()
    }
    const url = new URL(baseUrl as string)
    url.pathname = `/${database}`
    const plugin = sanityStorage({
      projectId: 'demo',
      dataset: 'development',
      token: 'synthetic-video-fixture-token',
      folders: false,
      collections: { media: true },
      resolveFetch: () => async (input, init) => {
        const request = input instanceof Request ? input : new Request(input, init)
        const requestURL = new URL(request.url)
        const path = requestURL.pathname
        const kind = path.includes('/assets/files/')
          ? 'file'
          : path.includes('/assets/images/')
            ? 'image'
            : null
        if (!kind) {
          const hash = JSON.parse(requestURL.searchParams.get('$hash') ?? 'null')
          return Response.json({ result: uploadedFiles.get(hash) ?? null })
        }
        if (kind === 'image' && rejectPoster) {
          return Response.json({ message: 'Fixture poster write failed' }, { status: 400 })
        }
        const bytes = Buffer.from(await request.arrayBuffer())
        uploads.push({ kind, bytes })
        const sha1hash = createHash('sha1').update(bytes).digest('hex')
        const extension = kind === 'file' ? 'mp4' : 'jpg'
        const key = kind === 'file' ? sha1hash : `${sha1hash}-1x1`
        const assetPath = `${kind === 'file' ? 'files' : 'images'}/demo/development/${key}.${extension}`
        const document = {
          _id: `${kind}-${key}-${extension}`,
          _type: `sanity.${kind}Asset`,
          _rev: 'fixture',
          _createdAt: new Date(0).toISOString(),
          _updatedAt: new Date(0).toISOString(),
          assetId: sha1hash,
          extension,
          originalFilename: requestURL.searchParams.get('filename'),
          mimeType: kind === 'file' ? 'video/mp4' : 'image/jpeg',
          path: assetPath,
          sha1hash,
          size: bytes.length,
          url: `https://cdn.sanity.io/${assetPath}`,
          metadata: kind === 'file' ? { duration: 1, width: 32, height: 24 } : undefined,
        }
        if (kind === 'file') uploadedFiles.set(sha1hash, document)
        return Response.json({ document })
      },
    })
    payload = new BasePayload()
    await payload.init({
      config: await buildConfig(
        plugin({
          secret: 'fixture-video-poster-save',
          db: postgresAdapter({ pool: { connectionString: url.toString() }, push: true }),
          collections: [{ slug: 'media', upload: true, fields: [] }],
        } as never)
      ),
    })
    const user = { collection: 'users', id: 1 } as never
    const createVideo = (sourceHash: string | undefined) =>
      payload!.create({
        collection: 'media',
        user,
        file: { data: clip, mimetype: 'video/mp4', name: 'original.mp4', size: clip.length },
        data: {
          [POSTER_DRAFT_FIELD]: {
            jpeg: jpeg.toString('base64'),
            timestamp: 0.54,
            fileSize: clip.length,
            sourceHash,
          },
        },
      })
    const sourceHash = createHash('sha1').update(clip).digest('hex')
    await expect(createVideo(undefined)).rejects.toThrow()
    await expect(createVideo('0'.repeat(40))).rejects.toThrow()
    expect(uploads).toEqual([])

    rejectPoster = true
    await expect(createVideo(sourceHash)).rejects.toThrow('Could not save the selected poster')
    expect(uploads).toEqual([{ kind: 'file', bytes: clip }])
    rejectPoster = false
    const created = await createVideo(sourceHash)
    const originalId = getSanityAssetId(created as never)
    expect(originalId).toMatch(/^file-/)
    expect(created.poster.timestamp).toBe(0.54)
    expect(created.poster.sanity.asset._id).toMatch(/^image-/)
    expect(created[POSTER_DRAFT_FIELD]).toBeUndefined()
    expect(uploads).toEqual([
      { kind: 'file', bytes: clip },
      { kind: 'image', bytes: jpeg },
    ])
    const initial = await payload.findByID({ collection: 'media', id: created.id })
    expect(initial.updatedAt).toBe(created.updatedAt)
    expect(initial.poster.timestamp).toBe(0.54)

    const posterDraft = { jpeg: jpeg.toString('base64'), timestamp: 0.6, sourceAssetId: originalId }
    rejectPoster = true
    await expect(
      payload.update({
        collection: 'media',
        id: created.id,
        user,
        data: { [POSTER_DRAFT_FIELD]: posterDraft },
      })
    ).rejects.toThrow('Could not save the selected poster')
    rejectPoster = false
    const unchanged = await payload.findByID({ collection: 'media', id: created.id })
    expect(unchanged.poster.timestamp).toBe(0.54)
    await expect(
      payload.update({
        collection: 'media',
        id: created.id,
        user,
        data: { [POSTER_DRAFT_FIELD]: { ...posterDraft, sourceAssetId: 'file-stale-mp4' } },
      })
    ).rejects.toThrow('no longer matches')
    const saved = await payload.update({
      collection: 'media',
      id: created.id,
      user,
      data: { [POSTER_DRAFT_FIELD]: posterDraft },
    })
    expect(saved.poster.timestamp).toBe(0.6)
    expect(getSanityAssetId(saved as never)).toBe(originalId)
    const focalOnly = await payload.update({
      collection: 'media',
      id: created.id,
      user,
      data: { focalX: 30, focalY: 60 },
    })
    expect(focalOnly.poster.sanity.asset._id).toBe(saved.poster.sanity.asset._id)
    expect(getSanityAssetId(focalOnly as never)).toBe(originalId)
    expect(uploads.map(({ kind }) => kind)).toEqual(['file', 'image', 'image'])
  })
})
