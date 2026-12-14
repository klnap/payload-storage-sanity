import { createHash } from 'node:crypto'

import type { sanityStorage } from '../../src/payload/plugin'

export const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  'base64'
)

export function pngVariant(byteIndex: number): Buffer {
  const variant = Buffer.from(png)
  variant[byteIndex] = (variant[byteIndex] ?? 0) ^ 1
  return variant
}

type FixtureAsset = {
  _id: string
  _type: 'sanity.imageAsset' | 'sanity.fileAsset'
  _rev: string
  _createdAt: string
  _updatedAt: string
  assetId: string
  extension: 'png' | 'jpg' | 'mp4'
  mimeType: 'image/png' | 'image/jpeg' | 'video/mp4'
  path: string
  sha1hash: string
  size: number
  url: string
  metadata: {
    dimensions: {
      _type: 'sanity.imageDimensions'
      width: number
      height: number
      aspectRatio: number
    }
  }
}

export type SanityFixture = {
  assets: Map<string, FixtureAsset>
  /** Uploaded bytes by SHA-1, served back from the CDN URL. */
  bytes: Map<string, Buffer>
  deleteAttempts: string[]
  failNextMutation: boolean
  failNextDelete: boolean
  failNextUploadAfterStore: boolean
  failNextUploadBeforeStore: boolean
  beforeDelete?: () => Promise<Response | undefined>
  beforeReferenceQuery?: () => Promise<void>
}

async function requestBodyBuffer(body: BodyInit | null | undefined): Promise<Buffer> {
  if (body == null) return Buffer.alloc(0)
  if (typeof body === 'string') return Buffer.from(body)
  if (Buffer.isBuffer(body)) return body
  if (body instanceof ArrayBuffer) return Buffer.from(body)
  if (ArrayBuffer.isView(body)) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength)
  }
  if (body instanceof ReadableStream) {
    return Buffer.from(await new Response(body).arrayBuffer())
  }
  if (typeof body === 'object' && Symbol.asyncIterator in body) {
    const chunks: Buffer[] = []
    for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
      chunks.push(Buffer.from(chunk))
    }
    return Buffer.concat(chunks)
  }
  throw new TypeError(`Unsupported Sanity fixture request body: ${typeof body}`)
}

export function createSanityFixture(
  jpegDimensions?: (bytes: Buffer) => Promise<{ width: number; height: number }>
): SanityFixture & {
  resolveFetch: NonNullable<Parameters<typeof sanityStorage>[0]['resolveFetch']>
} {
  const fixture: SanityFixture = {
    assets: new Map(),
    bytes: new Map(),
    deleteAttempts: [],
    failNextMutation: false,
    failNextDelete: false,
    failNextUploadAfterStore: false,
    failNextUploadBeforeStore: false,
    beforeReferenceQuery: undefined,
  }

  const resolveFetch: NonNullable<Parameters<typeof sanityStorage>[0]['resolveFetch']> =
    () => async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input))

      if (url.hostname === 'cdn.sanity.io') {
        const hash = /([a-f0-9]{40})/.exec(url.pathname)?.[1]
        const stored = hash ? fixture.bytes.get(hash) : undefined
        if (!stored) return new Response(null, { status: 404 })
        return new Response(new Uint8Array(stored), { headers: { 'content-type': 'image/png' } })
      }

      const file = url.pathname.includes('/assets/files/production')
      if (url.pathname.includes('/assets/images/production') || file) {
        if (fixture.failNextUploadBeforeStore) {
          fixture.failNextUploadBeforeStore = false
          return Response.json(
            { message: 'fixture upload failed before storing bytes' },
            { status: 400 }
          )
        }

        const inputRequest = input instanceof Request ? input.clone() : undefined
        const body = init?.body ?? inputRequest?.body
        const bytes = await requestBodyBuffer(body)
        const hash = createHash('sha1').update(bytes).digest('hex')
        const existingAsset = fixture.assets.get(hash)
        const jpeg = !file && bytes[0] === 0xff && bytes[1] === 0xd8 && jpegDimensions
        const { width, height } = jpeg ? await jpegDimensions(bytes) : pngDimensions(bytes)
        const extension = file ? 'mp4' : jpeg ? 'jpg' : 'png'
        const kind = file ? 'file' : 'image'
        const name = file ? hash : `${hash}-${width}x${height}`
        const path = `${kind}s/demo/production/${name}.${extension}`
        const asset: FixtureAsset = existingAsset ?? {
          _id: `${kind}-${name}-${extension}`,
          _type: file ? 'sanity.fileAsset' : 'sanity.imageAsset',
          _rev: 'fixture-rev-1',
          _createdAt: new Date(0).toISOString(),
          _updatedAt: new Date(0).toISOString(),
          assetId: hash.slice(0, 12),
          extension,
          mimeType: file ? 'video/mp4' : jpeg ? 'image/jpeg' : 'image/png',
          path,
          sha1hash: hash,
          size: bytes.length,
          url: `https://cdn.sanity.io/${path}`,
          metadata: {
            dimensions: {
              _type: 'sanity.imageDimensions',
              width,
              height,
              aspectRatio: width / height,
            },
          },
        }
        if (!existingAsset) fixture.assets.set(hash, asset)
        if (!fixture.bytes.has(hash)) fixture.bytes.set(hash, bytes)

        if (fixture.failNextUploadAfterStore) {
          fixture.failNextUploadAfterStore = false
          return Response.json(
            { message: 'fixture response lost after asset creation' },
            { status: 400 }
          )
        }

        return Response.json({ document: asset })
      }

      if (url.pathname.includes('/data/query/production')) {
        if (url.searchParams.get('query')?.includes('references($assetId)')) {
          const beforeReferenceQuery = fixture.beforeReferenceQuery
          fixture.beforeReferenceQuery = undefined
          await beforeReferenceQuery?.()
          return Response.json({ result: 0 })
        }
        return Response.json({ result: null })
      }

      if (url.pathname.includes('/data/doc/production/')) {
        const id = decodeURIComponent(url.pathname.split('/').at(-1) ?? '')
        const asset = [...fixture.assets.values()].find((candidate) => candidate._id === id)
        return Response.json({ documents: asset ? [asset] : [] })
      }

      if (url.pathname.includes('/data/mutate/production')) {
        if (fixture.failNextMutation) {
          fixture.failNextMutation = false
          return Response.json({ message: 'fixture folder mutation failed' }, { status: 400 })
        }
        const inputRequest = input instanceof Request ? input.clone() : undefined
        const body = init?.body ?? inputRequest?.body
        const text = (await requestBodyBuffer(body)).toString('utf8')
        const bodyValue = JSON.parse(text || '{}') as {
          transactionId?: string
          mutations?: Array<{ delete?: string | { id?: string } }>
        }
        const mutations = bodyValue.mutations ?? []
        if (fixture.failNextDelete && mutations.some((mutation) => mutation.delete != null)) {
          fixture.failNextDelete = false
          return Response.json({ message: 'fixture delete rejected' }, { status: 429 })
        }
        if (mutations.some((mutation) => mutation.delete != null)) {
          const beforeDelete = fixture.beforeDelete
          fixture.beforeDelete = undefined
          const response = await beforeDelete?.()
          if (response) return response
        }
        const results = []
        for (const mutation of mutations) {
          const id = typeof mutation.delete === 'string' ? mutation.delete : mutation.delete?.id
          if (id) {
            fixture.deleteAttempts.push(id)
            results.push({ id, operation: 'delete' })
            for (const [hash, asset] of fixture.assets) {
              if (asset._id === id) fixture.assets.delete(hash)
            }
          }
        }
        return Response.json({
          transactionId: bodyValue.transactionId ?? 'stateful-fixture-transaction',
          results,
        })
      }

      return Response.json(
        { message: `Unexpected fixture route: ${url.pathname}` },
        { status: 404 }
      )
    }

  return Object.assign(fixture, { resolveFetch })
}

/** Reads width and height from a PNG IHDR chunk; falls back to 1x1 for non-PNG bytes. */
function pngDimensions(bytes: Buffer): { width: number; height: number } {
  if (bytes.length >= 24 && bytes.subarray(1, 4).toString('ascii') === 'PNG') {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
  }
  return { width: 1, height: 1 }
}

export function uploadFile(data: Buffer, name: string) {
  return { data, mimetype: 'image/png', name, size: data.length }
}
