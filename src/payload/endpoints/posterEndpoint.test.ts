import { describe, expect, mock, test } from 'bun:test'
import type { SanityClient } from '@sanity/client'
import type { Endpoint } from 'payload'
import {
  SANITY_UPLOAD_POSTER_PROTOCOL_VERSION,
  signSanityUploadReceipt,
  signSanityUploadTicket,
} from '../../transports/protocol'
import {
  SANITY_UPLOAD_FINALIZATION_SUFFIX,
  SANITY_UPLOAD_SESSION_COLLECTION,
} from '../upload-transport/sessionCollection'
import { createSanityVideoPosterEndpoint } from './posterEndpoint'

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
const video = {
  id: 'video-1',
  filename: 'video.mp4',
  mimeType: 'video/mp4',
  sanity: { asset: { _id: 'file-video-asset', metadata: { duration: 12 } } },
}
const posterAsset = {
  _id: 'image-poster-asset',
  _type: 'sanity.imageAsset',
  _createdAt: '',
  _updatedAt: '',
  _rev: '',
  assetId: 'poster',
  extension: 'jpg',
  mimeType: 'image/jpeg',
  path: 'images/demo/production/poster.jpg',
  sha1hash: '',
  size: jpeg.byteLength,
  url: 'https://cdn.sanity.io/images/demo/production/poster.jpg',
}
const transportSecret = '0123456789abcdef0123456789abcdef' //gitleaks:allow fixed fixture key

async function makeExternalRequest({
  currentVideo = video,
  finalized = true,
  failFinalizationOnce = false,
}: {
  currentVideo?: typeof video
  finalized?: boolean
  failFinalizationOnce?: boolean
} = {}) {
  const issuedAt = Date.now() - 1_000
  const claims = {
    audience: 'https://upload.example.test',
    claimEndpoint: 'https://payload.example.test/api/sanity-storage/upload/claim',
    collection: 'media',
    dataset: 'production',
    documentId: 'video-1',
    expiresAt: Date.now() + 60_000,
    filename: 'poster.jpg',
    issuedAt,
    maxSize: 1024,
    mimeType: 'image/jpeg',
    nonce: 'poster-nonce',
    operation: 'update' as const,
    posterTimestamp: 4.25,
    projectId: 'project',
    role: 'poster' as const,
    size: jpeg.byteLength,
    sourceAssetId: 'file-video-asset',
    subject: 'users:user-1',
    version: SANITY_UPLOAD_POSTER_PROTOCOL_VERSION,
  }
  const ticket = await signSanityUploadTicket(claims, transportSecret)
  const receipt = await signSanityUploadReceipt(
    {
      assetId: posterAsset._id,
      audience: claims.audience,
      collection: claims.collection,
      dataset: claims.dataset,
      documentId: claims.documentId,
      filename: claims.filename,
      issuedAt,
      mimeType: claims.mimeType,
      nonce: claims.nonce,
      operation: claims.operation,
      posterTimestamp: claims.posterTimestamp,
      projectId: claims.projectId,
      role: claims.role,
      size: claims.size,
      sourceAssetId: claims.sourceAssetId,
      subject: claims.subject,
      version: claims.version,
    },
    transportSecret
  )
  const claim = { ...claims, kind: 'claim' }
  const finalization = { ...claims, assetId: posterAsset._id, kind: 'finalization' }
  let storedVideo = currentVideo
  let committedFinalization = finalized
  let failCreate = failFinalizationOnce
  let transactionSnapshot: typeof storedVideo | null = null
  const update = mock(async ({ data }: { data: Record<string, unknown> }) => {
    storedVideo = { ...storedVideo, ...data }
    return storedVideo
  })
  const create = mock(async () => {
    if (failCreate) {
      failCreate = false
      throw new Error('simulated finalization ledger failure')
    }
    committedFinalization = true
    return {}
  })
  const requestBody = new TextEncoder().encode(
    JSON.stringify({
      sanityUpload: {
        protocolVersion: claims.version,
        receipt: receipt.token,
        ticket: ticket.token,
      },
    })
  )
  const req = {
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(requestBody)
        controller.close()
      },
    }),
    context: {},
    headers: new Headers({
      'content-length': String(requestBody.byteLength),
      'content-type': 'application/json',
    }),
    payload: {
      db: {
        packageName: '@payloadcms/db-postgres',
        sessions: {
          'poster-tx': {
            db: {
              execute: async (query: string) => ({
                rows: query.includes('show transaction_isolation')
                  ? [{ transaction_isolation: 'read committed' }]
                  : [{ locked: true }],
              }),
            },
          },
        },
        beginTransaction: mock(async () => {
          transactionSnapshot = structuredClone(storedVideo)
          return 'poster-tx'
        }),
        commitTransaction: mock(async () => {
          transactionSnapshot = null
        }),
        rollbackTransaction: mock(async () => {
          if (transactionSnapshot) storedVideo = transactionSnapshot
          transactionSnapshot = null
        }),
      },
      collections: { media: { config: { access: {}, upload: { adapter: 'sanity' } } } },
      create,
      find: async () => ({ docs: [storedVideo] }),
      findByID: async ({ collection, id }: { collection: string; id: string }) => {
        if (collection === 'media') return storedVideo
        if (collection !== SANITY_UPLOAD_SESSION_COLLECTION) return null
        if (id === claims.nonce) return claim
        if (id === `${claims.nonce}${SANITY_UPLOAD_FINALIZATION_SUFFIX}` && committedFinalization) {
          return finalization
        }
        return null
      },
      update,
    },
    routeParams: { id: 'video-1' },
    user: { id: 'user-1', collection: 'users' },
  }
  const client = {
    config: () => ({ token: 'test-token' }),
    fetch: mock(async () => posterAsset),
    getDocument: mock(async () => posterAsset),
  } as unknown as SanityClient
  const endpoint = createSanityVideoPosterEndpoint({
    client,
    collectionSlug: 'media',
    dataset: 'production',
    folder: false,
    maxSizeBytes: 1024,
    projectId: 'project',
    transport: {
      endpoint: claims.audience,
      maxSizeBytes: claims.maxSize,
      protocolVersion: 2,
      secret: transportSecret,
    },
  })
  return { client, create, endpoint, req, requestBody, update }
}

function makeRequest(
  bytes: Uint8Array,
  accessUpdate?: (args: { data: { filesize: number } }) => boolean | Promise<boolean>
) {
  const update = mock(async () => ({}))
  const upload = mock(async () => posterAsset)
  const req = {
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes)
        controller.close()
      },
    }),
    context: {},
    headers: new Headers({
      'content-length': String(bytes.byteLength),
      'content-type': 'image/jpeg',
      'x-sanity-poster-timestamp': '4.25',
      'x-sanity-video-asset-id': 'file-video-asset',
    }),
    payload: {
      collections: {
        media: {
          config: {
            access: accessUpdate ? { update: accessUpdate } : {},
            upload: { adapter: 'sanity' },
          },
        },
      },
      find: async () => ({ docs: [video] }),
      findByID: async () => video,
      update,
    },
    routeParams: { id: 'video-1' },
    user: { id: 'user-1', collection: 'users' },
  }
  const client = { assets: { upload } } as unknown as SanityClient
  return { client, req, update, upload }
}

describe('createSanityVideoPosterEndpoint', () => {
  test('validates and persists a confirmed image poster on its video document', async () => {
    const { client, req, update, upload } = makeRequest(jpeg)
    const endpoint = createSanityVideoPosterEndpoint({
      client,
      collectionSlug: 'media',
      dataset: 'production',
      folder: false,
      maxSizeBytes: 1024,
      projectId: 'project',
    })
    const response = await (endpoint as Endpoint).handler(req as never)

    expect(response.status).toBe(200)
    expect(upload).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'media',
        data: {
          poster: { sanity: { asset: posterAsset }, timestamp: 4.25 },
        },
        id: 'video-1',
        overrideAccess: false,
      })
    )
    expect(req.context).toEqual({})
  })

  test('rejects bytes that do not match an image signature before upload', async () => {
    const { client, req, upload } = makeRequest(new Uint8Array([0, 1, 2, 3]))
    const endpoint = createSanityVideoPosterEndpoint({
      client,
      collectionSlug: 'media',
      dataset: 'production',
      folder: false,
      maxSizeBytes: 1024,
      projectId: 'project',
    })
    const response = await (endpoint as Endpoint).handler(req as never)

    expect(response.status).toBe(415)
    expect(upload).not.toHaveBeenCalled()
  })

  test('rejects unauthorized users and timestamps outside the current video', async () => {
    const unauthorized = makeRequest(jpeg)
    unauthorized.req.user = null
    const readBody = mock(() => new ReadableStream<Uint8Array>({ start: () => undefined }))
    Object.defineProperty(unauthorized.req, 'body', { configurable: true, get: readBody })
    const endpoint = createSanityVideoPosterEndpoint({
      client: unauthorized.client,
      collectionSlug: 'media',
      dataset: 'production',
      folder: false,
      maxSizeBytes: 1024,
      projectId: 'project',
    })
    expect((await (endpoint as Endpoint).handler(unauthorized.req as never)).status).toBe(403)
    expect(readBody).not.toHaveBeenCalled()
    expect(unauthorized.upload).not.toHaveBeenCalled()

    const outOfRange = makeRequest(jpeg)
    outOfRange.req.headers.set('x-sanity-poster-timestamp', '13')
    expect((await (endpoint as Endpoint).handler(outOfRange.req as never)).status).toBe(403)
    expect(outOfRange.upload).not.toHaveBeenCalled()
  })

  test('enforces the poster size limit before Sanity upload', async () => {
    const { client, req, upload } = makeRequest(new Uint8Array(1025))
    const endpoint = createSanityVideoPosterEndpoint({
      client,
      collectionSlug: 'media',
      dataset: 'production',
      folder: false,
      maxSizeBytes: 1024,
      projectId: 'project',
    })

    expect((await (endpoint as Endpoint).handler(req as never)).status).toBe(413)
    expect(upload).not.toHaveBeenCalled()
  })

  test('uses the measured size for access checks when Content-Length is absent', async () => {
    const accessUpdate = mock(({ data }: { data: { filesize: number } }) => {
      return data.filesize === jpeg.byteLength
    })
    const { client, req, upload } = makeRequest(jpeg, accessUpdate)
    req.headers.delete('content-length')
    const endpoint = createSanityVideoPosterEndpoint({
      client,
      collectionSlug: 'media',
      dataset: 'production',
      folder: false,
      maxSizeBytes: 1024,
      projectId: 'project',
    })

    const response = await (endpoint as Endpoint).handler(req as never)

    expect(response.status).toBe(200)
    expect(accessUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { filename: 'poster', filesize: jpeg.byteLength, mimeType: 'image/jpeg' },
      })
    )
    expect(upload).toHaveBeenCalledTimes(1)
  })

  test('makes valid external poster finalization replay idempotent', async () => {
    const { client, create, endpoint, req, update } = await makeExternalRequest()

    const response = await (endpoint as Endpoint).handler(req as never)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      status: 'finalized',
      assetId: posterAsset._id,
    })
    expect(client.fetch).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })

  test('rejects a poster ticket after its source video asset changes', async () => {
    const changedVideo = {
      ...video,
      sanity: { asset: { ...video.sanity.asset, _id: 'file-replaced-video' } },
    }
    const { client, create, endpoint, req, update } = await makeExternalRequest({
      currentVideo: changedVideo,
      finalized: false,
    })

    const response = await (endpoint as Endpoint).handler(req as never)

    expect(response.status).toBe(403)
    expect(client.fetch).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })

  test('rolls back poster persistence when the replay ledger write fails, then permits retry', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = mock(
      async () =>
        new Response(jpeg, {
          status: 206,
          headers: { 'content-range': `bytes 0-3/${jpeg.byteLength}` },
        })
    ) as typeof fetch
    const { client, create, endpoint, req, requestBody, update } = await makeExternalRequest({
      finalized: false,
      failFinalizationOnce: true,
    })
    const db = req.payload.db

    try {
      const failed = await (endpoint as Endpoint).handler(req as never)
      expect(failed.status).toBe(500)
      expect(db.rollbackTransaction).toHaveBeenCalledTimes(1)
      expect(db.commitTransaction).not.toHaveBeenCalled()
      const rolledBackVideo = (await req.payload.findByID({
        collection: 'media',
        id: 'video-1',
      })) as typeof video
      expect(rolledBackVideo).not.toHaveProperty('poster')

      req.body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(requestBody)
          controller.close()
        },
      })
      const retried = await (endpoint as Endpoint).handler(req as never)
      expect(retried.status).toBe(200)
      expect(db.commitTransaction).toHaveBeenCalledTimes(1)
      expect(update).toHaveBeenCalledTimes(2)
      expect(create).toHaveBeenCalledTimes(2)
      expect(client.fetch).toHaveBeenCalled()
      expect(await req.payload.findByID({ collection: 'media', id: 'video-1' })).toMatchObject({
        poster: { sanity: { asset: { _id: posterAsset._id } }, timestamp: 4.25 },
      })
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('bounds JSON receipt parsing before reading oversized request bodies', async () => {
    const { client, create, endpoint, req, update } = await makeExternalRequest()
    req.headers.set('content-length', '24577')
    req.body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(24577))
        controller.close()
      },
    })

    const response = await (endpoint as Endpoint).handler(req as never)

    expect(response.status).toBe(413)
    expect(client.fetch).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })
})
