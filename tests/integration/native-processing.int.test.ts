import { afterEach, describe, expect, test } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { buildConfig, getPayload, handleEndpoints, type Payload } from 'payload'
import { Client } from 'pg'
import sharp from 'sharp'
import { POSTER_DRAFT_FIELD } from '@/core/contracts'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { retrySanityAssetCleanup } from '@/payload/lifecycle/assetCleanup'
import { SANITY_ASSET_CLEANUP_COLLECTION } from '@/payload/lifecycle/assetCleanup/collection'
import {
  SANITY_UPLOAD_FINALIZATION_SUFFIX,
  SANITY_UPLOAD_SESSION_COLLECTION,
} from '@/payload/upload-transport/sessionCollection'
import { getSanityAssetId } from '@/sanity/assets'
import { createSanityClient } from '@/sanity/client'
import { signSanityUploadReceipt, verifySanityUploadTicket } from '@/transports/protocol'
import { resolveNativeExecutables } from '../../src/native/executables'
import { sanityStorage } from '../../src/server'
import { createSanityFixture } from '../helpers/sanityFixture'

const baseUrl = process.env.PAYLOAD_STORAGE_SANITY_TEST_DATABASE_URL?.trim()
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = 'true'
const origin = 'https://payload.test'

describe.skipIf(!baseUrl)('native image processing over Payload REST and PostgreSQL', () => {
  let payload: Payload | undefined
  let database: string | undefined
  let fixture = createSanityFixture()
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

  test.each(['internal', 'external', 'external-reused'] as const)(
    '%s upload stages once and rejects unauthorized, cancelled, and stale saves',
    async (transportMode) => {
      const verifyVideo = transportMode === 'internal' && process.env.PSS_TEST_NATIVE_VIDEO === '1'
      fixture = createSanityFixture(async (bytes) => {
        const { width, height } = await sharp(bytes).metadata()
        return { width, height }
      })
      const transport =
        transportMode !== 'internal'
          ? {
              endpoint: 'https://upload.example.test/upload',
              protocolVersion: 2 as const,
              maxSizeBytes: 500_000,
              secret: 'integration-native-transport-shared-secret',
            }
          : undefined
      database = `pss_native_${randomBytes(6).toString('hex')}`
      const client = await admin()
      try {
        await client.query(`create database "${database}"`)
      } finally {
        await client.end()
      }
      const url = new URL(baseUrl!)
      url.pathname = `/${database}`
      globalThis.fetch = (async (input, init) => {
        const target = new URL(input instanceof Request ? input.url : String(input))
        if (target.hostname === 'cdn.sanity.io') return fixture.resolveFetch!()(input, init)
        return originalFetch(input, init)
      }) as typeof fetch
      let mayCreate = true
      const plugin = sanityStorage({
        projectId: 'demo',
        dataset: 'production',
        token: 'synthetic-fixture-token',
        processing: { image: 'server', ...(verifyVideo && { video: 'server' }) },
        upload: transport ? { transport } : undefined,
        optimization: { image: { maxLongEdge: 32 } },
        folders: false,
        deleteSanityAssets: Boolean(transport),
        resolveFetch: fixture.resolveFetch,
      })
      const config = await buildConfig(
        plugin({
          secret: 'isolated native processing integration test',
          serverURL: origin,
          csrf: ['https://admin.alt.test'],
          db: postgresAdapter({ push: true, pool: { connectionString: url.toString() } }),
          admin: { user: 'users' },
          collections: [
            { slug: 'users', auth: true, fields: [] },
            {
              slug: 'media',
              upload: true,
              fields: [],
              access: {
                create: ({ req }) => Boolean(req.user && mayCreate),
                update: ({ req }) => Boolean(req.user),
              },
            },
          ],
        }) as never
      )
      payload = await getPayload({ config, key: database })
      const credentials = { email: 'native@example.test', password: 'testing-native-processing' }
      await payload.create({ collection: 'users', data: credentials })
      const token = (await payload.login({ collection: 'users', data: credentials })).token
      const call = (path: string, init: RequestInit, auth = true) =>
        handleEndpoints({
          config,
          payloadInstanceCacheKey: database,
          request: new Request(origin + path, {
            ...init,
            headers: {
              ...Object.fromEntries(new Headers(init.headers)),
              ...(auth ? { authorization: `JWT ${token}` } : {}),
            },
          }),
        })
      const encoded = new Uint8Array(
        await sharp({
          create: { width: 64, height: 48, channels: 3, background: '#ff00ff' },
        })
          .png()
          .toBuffer()
      )
      const request = (target: object, bytes?: Uint8Array<ArrayBuffer>, auth = true, extra = {}) =>
        call(
          '/api/sanity-storage/processing',
          {
            method: 'POST',
            body: bytes,
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-Sanity-Processing': encodeURIComponent(
                JSON.stringify({
                  nonce: crypto.randomUUID(),
                  target,
                  operation: { kind: 'optimize' },
                  ...extra,
                })
              ),
            },
          },
          auth
        )
      const target = {
        collection: 'media',
        filename: 'original.png',
        mimeType: 'image/png',
        size: encoded.length,
        operation: 'create',
      }
      expect((await request(target, encoded, false)).status).toBe(403)
      expect(fixture.assets.size).toBe(0)
      let external: unknown
      let stagedSourceId: string | undefined
      if (transport) {
        const ticketReply = await call('/api/sanity-storage/upload/tickets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(target),
        })
        expect(ticketReply.status).toBe(200)
        const { ticket } = await ticketReply.json()
        const claims = await verifySanityUploadTicket(ticket, transport.secret, {
          audience: transport.endpoint,
        })
        const claim = await call(
          '/api/sanity-storage/upload/claim',
          {
            method: 'POST',
            headers: { authorization: `Bearer ${ticket}` },
          },
          false
        )
        expect(claim.status).toBe(201)
        // Simulated external byte transfer using the real signed claim and receipt protocol.
        const provider = createSanityClient({
          projectId: 'demo',
          dataset: 'production',
          token: 'synthetic-fixture-token',
          resolveFetch: fixture.resolveFetch,
        })
        const source = await provider.assets.upload('image', Buffer.from(encoded), {
          contentType: target.mimeType,
          filename: target.filename,
        })
        stagedSourceId = source._id
        if (transportMode === 'external') {
          const transferred = [...fixture.assets.values()].find((asset) => asset._id === source._id)
          transferred!._createdAt = new Date().toISOString()
        }
        const receipt = await signSanityUploadReceipt(
          {
            ...claims,
            assetId: source._id,
            issuedAt: Date.now(),
          },
          transport.secret
        )
        external = { sanityUpload: { protocolVersion: 2, ticket, receipt: receipt.token } }
      }
      // Next.js can supply an empty request stream for a POST without a body.
      const emptyBody = new Uint8Array(0)
      const prepared = await request(target, transport ? emptyBody : encoded, true, { external })
      expect(prepared.status).toBe(200)
      const reference = await prepared.json()
      expect(reference).toMatchObject({ filename: 'original.png', mimeType: 'image/png' })
      expect((await payload.count({ collection: 'media' })).totalDocs).toBe(0)
      expect(fixture.assets.size).toBe(transport ? 2 : 1)

      const save = (reference: unknown, id?: number, data = {}) => {
        const form = new FormData()
        form.set('_payload', JSON.stringify(data))
        if (reference !== undefined) form.set('file', JSON.stringify(reference))
        return call(`/api/media${id ? `/${id}` : ''}`, {
          method: id ? 'PATCH' : 'POST',
          body: form,
        })
      }
      mayCreate = false
      expect((await save(reference)).status).toBe(403)
      if (stagedSourceId) {
        expect(
          (await payload.count({ collection: SANITY_ASSET_CLEANUP_COLLECTION })).totalDocs
        ).toBe(0)
        expect(fixture.deleteAttempts).toEqual([])
      }
      mayCreate = true
      const attempts = await Promise.all([save(reference), save(reference)])
      expect(attempts.filter(({ status }) => status === 201)).toHaveLength(1)
      const response = await attempts.find(({ status }) => status === 201)!.json()
      expect(response.doc).toMatchObject({ width: 32, height: 24 })
      expect((await save(reference)).ok).toBe(false)
      if (external) {
        expect(
          (
            await save({
              filename: target.filename,
              mimeType: target.mimeType,
              size: target.size,
              clientUploadContext: external,
            })
          ).ok
        ).toBe(false)
      }
      expect((await payload.count({ collection: 'media' })).totalDocs).toBe(1)

      const document = response.doc
      const sourceAssetId = getSanityAssetId(document)
      if (stagedSourceId) {
        expect(sourceAssetId).not.toBe(stagedSourceId)
        const candidate = await payload.find({
          collection: SANITY_ASSET_CLEANUP_COLLECTION,
          where: { assetId: { equals: stagedSourceId } },
        })
        expect(candidate.docs).toHaveLength(transportMode === 'external-reused' ? 0 : 1)
      }
      if (stagedSourceId && transportMode === 'external') {
        expect(
          (
            await payload.find({
              collection: SANITY_ASSET_CLEANUP_COLLECTION,
              where: { assetId: { equals: stagedSourceId } },
            })
          ).docs[0]?.status
        ).toBe('retained')
        expect(fixture.deleteAttempts).toEqual([])

        // Expire only this test's native claim, then exercise the existing reconciliation runner.
        const pins = await payload.find({
          collection: SANITY_UPLOAD_SESSION_COLLECTION,
          where: { processingSourceAssetId: { equals: stagedSourceId } },
        })
        expect(pins.docs).toHaveLength(1)
        expect(String(pins.docs[0]?.id)).not.toEndWith(SANITY_UPLOAD_FINALIZATION_SUFFIX)
        await payload.update({
          collection: SANITY_UPLOAD_SESSION_COLLECTION,
          id: pins.docs[0]!.id,
          data: { expiresAt: Date.now() - 1 },
        })
        const result = await retrySanityAssetCleanup({
          payload,
          client: createSanityClient({
            projectId: 'demo',
            dataset: 'production',
            token: 'synthetic-fixture-token',
            resolveFetch: fixture.resolveFetch,
          }),
          collectionSlugs: ['media'],
        })
        expect(result).toMatchObject({ deleted: 1, failed: 0 })
        expect(fixture.deleteAttempts).toEqual([stagedSourceId])
        expect([...fixture.assets.values()].map(({ _id }) => _id)).toEqual([sourceAssetId!])
      }
      const cropTarget = {
        ...target,
        operation: 'update',
        documentId: document.id,
        size: document.filesize,
      }
      const cropRequest = {
        sourceAssetId,
        operation: { kind: 'crop', rect: { left: 3, top: 2, width: 16, height: 16 } },
      }
      expect((await request(cropTarget, new Uint8Array([1]), true, cropRequest)).status).toBe(409)
      const serveFetch = globalThis.fetch
      globalThis.fetch = (async (input, init) =>
        new URL(input instanceof Request ? input.url : String(input)).hostname === 'cdn.sanity.io'
          ? new Response(null, { status: 403 })
          : serveFetch(input, init)) as typeof fetch
      const denied = await request(cropTarget, emptyBody, true, cropRequest)
      globalThis.fetch = serveFetch
      expect(denied.status).toBe(502)
      expect((await denied.json()).key).toBe(K.imageSourceUnavailable)
      // Sanity's CDN can serve a valid rendition whose bytes differ from the stored original.
      globalThis.fetch = (async (input, init) => {
        const response = await serveFetch(input, init)
        if (
          new URL(input instanceof Request ? input.url : String(input)).hostname !== 'cdn.sanity.io'
        )
          return response
        const rendition = await sharp(Buffer.from(await response.arrayBuffer()))
          .png({ palette: true })
          .toBuffer()
        expect(rendition.length).not.toBe(cropTarget.size)
        expect(rendition.length).toBeLessThan(cropTarget.size)
        return new Response(rendition, {
          headers: { 'content-length': String(rendition.length), 'content-type': 'image/png' },
        })
      }) as typeof fetch
      const rendered = await request(cropTarget, emptyBody, true, cropRequest)
      globalThis.fetch = serveFetch
      expect(rendered.status).toBe(200)
      expect(await rendered.json()).toMatchObject({ mimeType: 'image/png' })
      const crop = await request(cropTarget, emptyBody, true, cropRequest)
      expect(crop.status).toBe(200)
      const cropReference = await crop.json()
      // Crops touching the source bounds succeed through the endpoint with the exact output size.
      for (const rect of [
        { left: 0, top: 0, width: 32, height: 24 },
        { left: 12, top: 0, width: 20, height: 24 },
        { left: 0, top: 6, width: 32, height: 18 },
      ]) {
        const edge = await request(cropTarget, emptyBody, true, {
          sourceAssetId,
          operation: { kind: 'crop', rect },
        })
        expect(edge.status).toBe(200)
        expect((await edge.json()).preview).toMatchObject({
          width: rect.width,
          height: rect.height,
        })
      }
      // An out-of-bounds crop fails with an image error and leaves the stored asset untouched.
      const beyond = await request(cropTarget, emptyBody, true, {
        sourceAssetId,
        operation: { kind: 'crop', rect: { left: 20, top: 0, width: 20, height: 24 } },
      })
      expect(beyond.status).toBe(422)
      expect((await beyond.json()).key).not.toBe(K.videoProcessingInput)
      expect(
        getSanityAssetId(
          (await payload.findByID({ collection: 'media', id: document.id })) as never
        )
      ).toBe(sourceAssetId!)
      // Payload's CSRF allowlist decides the accepted origins, not only the configured serverURL.
      const withOrigin = (value: string) =>
        call('/api/sanity-storage/processing', {
          method: 'POST',
          headers: {
            Origin: value,
            'X-Sanity-Processing': encodeURIComponent(
              JSON.stringify({ nonce: crypto.randomUUID(), target: cropTarget, ...cropRequest })
            ),
          },
        })
      expect((await withOrigin('https://admin.alt.test')).status).toBe(200)
      const foreign = await withOrigin('https://evil.test')
      expect(foreign.status).toBe(403)
      expect((await foreign.json()).key).toBe(K.apiForbidden)
      // The streamed response reports real bytes sent to Sanity as an `upload` phase.
      const streamed = await call('/api/sanity-storage/processing', {
        method: 'POST',
        headers: {
          Accept: 'application/x-ndjson',
          'X-Sanity-Processing': encodeURIComponent(
            JSON.stringify({ nonce: crypto.randomUUID(), target: cropTarget, ...cropRequest })
          ),
        },
      })
      const events = (await streamed.text())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { progress?: number; phase?: string; status?: number })
      const uploads = events.filter((event) => event.phase === 'upload')
      expect(uploads.length).toBeGreaterThan(0)
      expect(uploads.at(-1)?.progress).toBe(1)
      expect(events.at(-1)?.status).toBe(200)
      const cancelNonce = crypto.randomUUID()
      const another = await request(
        {
          ...target,
          operation: 'update',
          documentId: document.id,
          size: document.filesize,
        },
        undefined,
        true,
        {
          nonce: cancelNonce,
          sourceAssetId,
          operation: { kind: 'crop', rect: { left: 1, top: 1, width: 18, height: 18 } },
        }
      )
      expect(another.status).toBe(200)
      const cancelledReference = await another.json()
      const cancelPath = `/api/sanity-storage/processing/${cancelNonce}`
      expect((await call(cancelPath, { method: 'DELETE' }, false)).status).toBe(403)
      expect((await call(cancelPath, { method: 'DELETE' })).status).toBe(204)
      expect((await save(cancelledReference, document.id)).ok).toBe(false)
      await payload.update({ collection: 'media', id: document.id, data: { focalX: 59 } })
      expect((await save(cropReference, document.id)).ok).toBe(false)
      const current = await payload.findByID({ collection: 'media', id: document.id })
      expect(getSanityAssetId(current as never)).toBe(sourceAssetId!)
      expect(current.focalX).toBe(59)

      if (verifyVideo) {
        const count = fixture.assets.size
        const video = Bun.spawnSync([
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
        expect(video.exitCode).toBe(0)
        const videoTarget = {
          ...target,
          filename: 'original.mp4',
          mimeType: 'video/mp4',
          size: video.stdout.length,
        }
        const crop = await request(videoTarget, new Uint8Array(video.stdout), true, {
          operation: {
            kind: 'crop',
            rect: { left: 8, top: 0, width: 32, height: 48 },
            posterTimestamp: 0.1,
            posterRequired: true,
          },
        })
        const cropped = await crop.json()
        expect({ status: crop.status, errors: cropped.errors }).toEqual({
          status: 200,
          errors: undefined,
        })
        expect(cropped.preview).toMatchObject({ width: 32, height: 48 })
        expect(fixture.assets.size).toBe(count + 2)
        const posterTarget = { ...videoTarget, size: cropped.size }
        const response = await save(cropped)
        const { doc, errors } = await response.json()
        expect({ status: response.status, errors }).toEqual({ status: 201, errors: undefined })
        expect(getSanityAssetId(doc)).toBe(
          [...fixture.assets.values()].find((asset) => asset._type === 'sanity.fileAsset')?._id ??
            ''
        )
        expect(doc).toMatchObject({
          width: 32,
          height: 48,
          poster: {
            timestamp: 0.1,
            sanity: { asset: { metadata: { dimensions: { width: 32, height: 48 } } } },
          },
        })
        const savedVideoId = getSanityAssetId(doc)
        const existingTarget = { ...posterTarget, operation: 'update', documentId: doc.id }
        const originalFrame = await request(existingTarget, emptyBody, true, {
          sourceAssetId: savedVideoId,
          operation: { kind: 'poster', timestamp: 0.65 },
        })
        expect(originalFrame.status).toBe(200)
        const posterOnly = await originalFrame.json()
        expect(posterOnly.preview).not.toBe(cropped.preview.posterURL)
        const updated = await save(undefined, doc.id, {
          [POSTER_DRAFT_FIELD]: { operationId: posterOnly.operationId },
        })
        expect(updated.status).toBe(200)
        const updatedDoc = (await updated.json()).doc
        expect(updatedDoc.poster.timestamp).toBe(0.65)
        expect(getSanityAssetId(updatedDoc)).toBe(savedVideoId)
        expect(fixture.assets.size).toBe(count + 3)
      }
    },
    30_000
  )
})
