import { afterEach, describe, expect, test } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { buildConfig, getPayload, handleEndpoints, type Payload } from 'payload'
import { Client } from 'pg'
import sharp from 'sharp'
import { nativePreparation } from '@/admin/upload/save/nativePreparation'
import type { PendingImageCrop, PendingVideoEdit } from '@/admin/upload/save/preparationContract'
import {
  createServerPreparation,
  type ServerPreparationEnv,
} from '@/admin/upload/save/serverPreparation'
import { POSTER_DRAFT_FIELD } from '@/core/contracts'
import { getSanityAssetId } from '@/sanity/assets'
import { resolveNativeExecutables } from '../../src/native/executables'
import { sanityStorage } from '../../src/server'
import { createSanityFixture } from '../helpers/sanityFixture'

// The production server adapter (`createServerPreparation` + `nativePreparation`) calling the real
// native endpoint, Payload and PostgreSQL, with real Sharp. The provider is the synthetic Sanity
// fixture, so nothing here reaches a real dataset. Video also runs real FFmpeg, and only when
// PSS_TEST_NATIVE_VIDEO=1 is set; FFmpeg is found the way the plugin finds it.

const baseUrl = process.env.PAYLOAD_STORAGE_SANITY_TEST_DATABASE_URL?.trim()
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = 'true'
const origin = 'https://payload.test'
const withVideo = process.env.PSS_TEST_NATIVE_VIDEO === '1'

describe.skipIf(!baseUrl)('server preparation adapter through the native endpoint', () => {
  let payload: Payload | undefined
  let database: string | undefined
  const originalFetch = globalThis.fetch

  async function admin() {
    const url = new URL(baseUrl!)
    url.pathname = '/postgres'
    const client = new Client({ connectionString: url.toString() })
    await client.connect()
    return client
  }

  afterEach(async () => {
    globalThis.fetch = originalFetch
    await payload?.destroy()
    await (payload?.db as unknown as { pool?: { end: () => Promise<void> } })?.pool?.end()
    if (!database) return
    const client = await admin()
    try {
      await client.query(`drop database if exists "${database}" `)
    } finally {
      await client.end()
    }
  })

  async function start() {
    const fixture = createSanityFixture(async (bytes) => {
      const { width, height } = await sharp(bytes).metadata()
      return { width, height }
    })
    database = `pss_adapter_${randomBytes(6).toString('hex')}`
    const client = await admin()
    try {
      await client.query(`create database "${database}"`)
    } finally {
      await client.end()
    }
    const url = new URL(baseUrl!)
    url.pathname = `/${database}`
    const plugin = sanityStorage({
      projectId: 'demo',
      // The synthetic fixture only serves this dataset name. It never reaches a real provider.
      dataset: 'production',
      token: 'synthetic-fixture-token',
      processing: { image: 'server', ...(withVideo && { video: 'server' }) },
      optimization: { image: { maxLongEdge: 32 } },
      folders: false,
      deleteSanityAssets: false,
      resolveFetch: fixture.resolveFetch,
    })
    const config = await buildConfig(
      plugin({
        secret: 'isolated server adapter integration test',
        serverURL: origin,
        db: postgresAdapter({ push: true, pool: { connectionString: url.toString() } }),
        admin: { user: 'users' },
        collections: [
          { slug: 'users', auth: true, fields: [] },
          { slug: 'media', upload: true, fields: [] },
        ],
      }) as never
    )
    payload = await getPayload({ config, key: database })
    const credentials = { email: 'adapter@example.test', password: 'testing-server-adapter' }
    await payload.create({ collection: 'users', data: credentials })
    const token = (await payload.login({ collection: 'users', data: credentials })).token
    // The editor sends same-origin, root-relative requests with the session. Route them to the app.
    globalThis.fetch = (async (input, init) => {
      const target = new URL(input instanceof Request ? input.url : String(input), origin)
      if (target.hostname === 'cdn.sanity.io') return fixture.resolveFetch!()(input, init)
      if (target.origin !== origin) return originalFetch(input, init)
      return handleEndpoints({
        config,
        payloadInstanceCacheKey: database,
        request: new Request(target, {
          ...init,
          headers: {
            ...Object.fromEntries(new Headers(init?.headers)),
            authorization: `JWT ${token}`,
          },
        }),
      })
    }) as typeof fetch
    const save = (reference: unknown, id?: number, data = {}) => {
      const form = new FormData()
      form.set('_payload', JSON.stringify(data))
      if (reference !== undefined) form.set('file', JSON.stringify(reference))
      return handleEndpoints({
        config,
        payloadInstanceCacheKey: database,
        request: new Request(`${origin}/api/media${id ? `/${id}` : ''}`, {
          method: id ? 'PATCH' : 'POST',
          body: form,
          headers: { authorization: `JWT ${token}` },
        }),
      })
    }
    return { fixture, save }
  }

  function adapterFor(overrides: Partial<ServerPreparationEnv> = {}) {
    const events: [number | undefined, string | undefined][] = []
    const notes: string[] = []
    const aborts = new AbortController()
    let began = 0
    const env: ServerPreparationEnv = {
      prepareNative: nativePreparation,
      apiRoute: '/api',
      collection: 'media',
      documentId: undefined,
      transport: undefined,
      sendFile: undefined as never,
      selectedFile: undefined,
      isSelected: () => true,
      storedSource: undefined,
      removeAudio: false,
      video: {
        activeSource: 'blob:video',
        isActiveSource: (source) => source === 'blob:video',
        savePosterWithDocument: true,
        hasStoredPoster: false,
        currentPosterTimestamp: 0.1,
      },
      rememberStagedCrop: () => notes.push('staged-crop'),
      warnTimecodeOmitted: () => notes.push('timecode'),
      ...overrides,
    }
    const context = {
      signal: aborts.signal,
      begin: () => began++,
      progress: (fraction?: number, phase?: string) => events.push([fraction, phase]),
    }
    return {
      adapter: createServerPreparation(env),
      context,
      events,
      notes,
      aborts,
      began: () => began,
    }
  }

  test('optimizes a new image, reports progress and finalizes through Payload', async () => {
    const { fixture, save } = await start()
    const png = new File(
      [
        await sharp({ create: { width: 64, height: 48, channels: 3, background: '#ff00ff' } })
          .png()
          .toBuffer(),
      ],
      'original.png',
      { type: 'image/png' }
    )
    const { adapter, context, events, began } = adapterFor({ selectedFile: png })
    const result = await adapter.prepare(
      { kind: 'optimize', media: 'image', file: png, hasPosterDraft: false },
      context
    )
    expect(result?.staged?.preview).toMatchObject({ width: 32, height: 24 })
    expect(began()).toBe(1)
    const uploads = events.filter(([, phase]) => phase === 'upload')
    expect(uploads.length).toBeGreaterThan(0)
    expect(uploads.at(-1)?.[0]).toBe(1)
    // Nothing is persisted before Save.
    expect((await payload!.count({ collection: 'media' })).totalDocs).toBe(0)
    const response = await save(result?.staged)
    const { doc, errors } = await response.json()
    expect({ status: response.status, errors }).toEqual({ status: 201, errors: undefined })
    expect(doc).toMatchObject({ width: 32, height: 24 })
    expect(fixture.assets.size).toBe(1)
  })

  test('crops a stored image from its Sanity asset without a local file', async () => {
    const { save } = await start()
    const png = new File(
      [
        await sharp({ create: { width: 64, height: 48, channels: 3, background: '#00ff00' } })
          .png()
          .toBuffer(),
      ],
      'original.png',
      { type: 'image/png' }
    )
    const first = adapterFor({ selectedFile: png })
    const staged = await first.adapter.prepare(
      { kind: 'optimize', media: 'image', file: png, hasPosterDraft: false },
      first.context
    )
    const created = (await (await save(staged?.staged)).json()).doc
    const crop = adapterFor({
      documentId: created.id,
      storedSource: {
        assetId: getSanityAssetId(created)!,
        filename: 'original.png',
        mimeType: 'image/png',
        size: created.filesize,
      },
    })
    const rect = { left: 2, top: 2, width: 16, height: 16 }
    const cropped = await crop.adapter.prepare(
      {
        kind: 'image-crop',
        pending: { rect, crop: {}, point: { x: 50, y: 50 } } as PendingImageCrop,
      },
      crop.context
    )
    expect(cropped?.staged?.preview).toMatchObject({ width: 16, height: 16 })
    expect(crop.notes).toEqual(['staged-crop'])
  })

  test('a cancelled preparation stages nothing', async () => {
    const { fixture } = await start()
    const png = new File([new Uint8Array([1, 2, 3])], 'original.png', { type: 'image/png' })
    const { adapter, context, aborts } = adapterFor({ selectedFile: png })
    aborts.abort(new DOMException('Processing cancelled.', 'AbortError'))
    await expect(
      adapter.prepare(
        { kind: 'optimize', media: 'image', file: png, hasPosterDraft: false },
        context
      )
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(fixture.assets.size).toBe(0)
  })

  test.skipIf(!withVideo)(
    'crops a video with its poster and then changes only the poster',
    async () => {
      const { fixture, save } = await start()
      const probe = Bun.spawnSync([
        (await resolveNativeExecutables()).ffmpeg,
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=red:s=64x48:r=12:d=0.5[a];color=blue:s=64x48:r=12:d=0.5[b];[a][b]concat=n=2:v=1:a=0',
        '-t',
        '1',
        '-an',
        '-c:v',
        'libx264',
        '-threads',
        '1',
        '-movflags',
        'frag_keyframe+empty_moov',
        '-f',
        'mp4',
        'pipe:1',
      ])
      expect(probe.exitCode).toBe(0)
      const video = new File([new Uint8Array(probe.stdout)], 'original.mp4', { type: 'video/mp4' })
      const frame = { source: 'blob:video', timestamp: 0.1 } as PendingVideoEdit['frame']
      const crop = adapterFor({ selectedFile: video })
      const edit = {
        source: video,
        updatedAt: 1,
        sourceWidth: 64,
        sourceHeight: 48,
        rect: { left: 8, top: 0, width: 32, height: 48 },
        frame,
        revision: 1,
        point: { x: 50, y: 50 },
      } as PendingVideoEdit
      const cropped = await crop.adapter.prepare({ kind: 'video-edit', edit }, crop.context)
      expect(cropped?.staged?.preview).toMatchObject({ width: 32, height: 48 })
      const created = await save(cropped?.staged)
      const { doc } = await created.json()
      expect(created.status).toBe(201)
      expect(doc.poster.timestamp).toBe(0.1)
      const assetsAfterCrop = fixture.assets.size

      const posterOnly = adapterFor({
        documentId: doc.id,
        storedSource: {
          assetId: getSanityAssetId(doc)!,
          filename: 'original.mp4',
          mimeType: 'video/mp4',
          size: doc.filesize,
        },
      })
      const poster = await posterOnly.adapter.prepare(
        {
          kind: 'video-edit',
          edit: {
            source: getSanityAssetId(doc)!,
            updatedAt: 1,
            sourceWidth: 32,
            sourceHeight: 48,
            rect: undefined,
            frame: { source: 'blob:video', timestamp: 0.65 },
            revision: 1,
            point: { x: 50, y: 50 },
          } as PendingVideoEdit,
        },
        posterOnly.context
      )
      expect(typeof poster?.poster?.operationId).toBe('string')
      const updated = await save(undefined, doc.id, {
        [POSTER_DRAFT_FIELD]: poster?.poster,
      })
      expect(updated.status).toBe(200)
      const updatedDoc = (await updated.json()).doc
      expect(updatedDoc.poster.timestamp).toBe(0.65)
      // A poster-only change keeps the stored video asset and adds only the new frame.
      expect(getSanityAssetId(updatedDoc)).toBe(getSanityAssetId(doc)!)
      expect(fixture.assets.size).toBe(assetsAfterCrop + 1)
    }
  )
})
