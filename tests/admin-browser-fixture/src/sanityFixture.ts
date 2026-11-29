import { createHash } from 'node:crypto'
import { deflateSync } from 'node:zlib'

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value
  for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
  return crc >>> 0
})

function pngChunk(type: string, data: Buffer) {
  const name = Buffer.from(type)
  const chunk = Buffer.allocUnsafe(data.length + 12)
  chunk.writeUInt32BE(data.length, 0)
  name.copy(chunk, 4)
  data.copy(chunk, 8)
  let crc = 0xffffffff
  for (const byte of Buffer.concat([name, data])) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, data.length + 8)
  return chunk
}

export function createPng(width: number, height: number, seed: number) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2

  const stride = width * 3 + 1
  const pixels = Buffer.allocUnsafe(stride * height)
  const red = 48 + ((seed * 47) % 160)
  const green = 48 + ((seed * 79) % 160)
  const blue = 48 + ((seed * 113) % 160)
  for (let y = 0; y < height; y += 1) {
    const row = y * stride
    pixels[row] = 0
    for (let x = 0; x < width; x += 1) {
      const offset = row + 1 + x * 3
      const stripe = Math.floor((x + y) / 32) % 2 ? 12 : 0
      pixels[offset] = Math.min(255, red + stripe)
      pixels[offset + 1] = Math.min(255, green + stripe)
      pixels[offset + 2] = Math.min(255, blue + stripe)
    }
  }

  return Buffer.concat([
    signature,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

type ImageAsset = {
  _id: string
  _type: 'sanity.imageAsset'
  _rev: string
  _createdAt: string
  _updatedAt: string
  assetId: string
  extension: 'png' | 'jpg'
  mimeType: 'image/png' | 'image/jpeg'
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

type FileAsset = {
  _id: string
  _type: 'sanity.fileAsset'
  _rev: string
  _createdAt: string
  _updatedAt: string
  assetId: string
  extension: string
  mimeType: string
  originalFilename: string
  path: string
  sha1hash: string
  size: number
  url: string
  metadata: { duration: number }
}

export function createSanityFixture() {
  const assets = new Map<string, ImageAsset>()
  const files = new Map<string, FileAsset>()
  const bytesByHash = new Map<string, { bytes: Buffer; contentType: string }>()

  const resolveFetch = () => async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))

    if (url.hostname === 'cdn.sanity.io') {
      const hash = /([a-f0-9]{40})/.exec(url.pathname)?.[1]
      const stored = hash ? bytesByHash.get(hash) : undefined
      return stored
        ? new Response(new Uint8Array(stored.bytes), {
            headers: { 'content-type': stored.contentType },
          })
        : new Response(null, { status: 404 })
    }

    if (url.pathname.includes('/assets/images/production')) {
      const request = input instanceof Request ? input.clone() : undefined
      const body = init?.body ?? request?.body
      const bytes = body ? Buffer.from(await new Response(body).arrayBuffer()) : Buffer.alloc(0)
      const hash = createHash('sha1').update(bytes).digest('hex')
      const mimeType =
        new Headers(init?.headers ?? request?.headers).get('Content-Type') ?? 'image/png'
      const extension = mimeType === 'image/jpeg' ? 'jpg' : 'png'
      const width = extension === 'png' && bytes.length >= 24 ? bytes.readUInt32BE(16) : 1
      const height = extension === 'png' && bytes.length >= 24 ? bytes.readUInt32BE(20) : 1
      const filename = `${hash}-${width}x${height}.${extension}`
      const asset = assets.get(hash) ?? {
        _id: `image-${hash}-${width}x${height}-${extension}`,
        _type: 'sanity.imageAsset' as const,
        _rev: 'fixture-rev-1',
        _createdAt: new Date(0).toISOString(),
        _updatedAt: new Date(0).toISOString(),
        assetId: hash.slice(0, 12),
        extension: extension as 'png' | 'jpg',
        mimeType: mimeType as 'image/png' | 'image/jpeg',
        path: `images/demo/production/${filename}`,
        sha1hash: hash,
        size: bytes.length,
        url: `https://cdn.sanity.io/images/demo/production/${filename}`,
        metadata: {
          dimensions: {
            _type: 'sanity.imageDimensions' as const,
            width,
            height,
            aspectRatio: width / height,
          },
        },
      }
      assets.set(hash, asset)
      bytesByHash.set(hash, { bytes, contentType: mimeType })
      return Response.json({ document: asset })
    }

    if (url.pathname.includes('/assets/files/production')) {
      const request = input instanceof Request ? input.clone() : undefined
      const body = init?.body ?? request?.body
      const bytes = body ? Buffer.from(await new Response(body).arrayBuffer()) : Buffer.alloc(0)
      const hash = createHash('sha1').update(bytes).digest('hex')
      const originalFilename = url.searchParams.get('filename') ?? 'fixture-video.mp4'
      const extension = originalFilename.split('.').at(-1) ?? 'mp4'
      const mimeType =
        new Headers(init?.headers ?? request?.headers).get('Content-Type') ?? 'video/mp4'
      const filename = `${hash}-${originalFilename}`
      const asset = files.get(hash) ?? {
        _id: `file-${hash}-${extension}`,
        _type: 'sanity.fileAsset' as const,
        _rev: 'fixture-rev-1',
        _createdAt: new Date(0).toISOString(),
        _updatedAt: new Date(0).toISOString(),
        assetId: hash.slice(0, 12),
        extension,
        mimeType,
        originalFilename,
        path: `files/demo/production/${filename}`,
        sha1hash: hash,
        size: bytes.length,
        url: `https://cdn.sanity.io/files/demo/production/${filename}`,
        metadata: { duration: 5 },
      }
      files.set(hash, asset)
      bytesByHash.set(hash, { bytes, contentType: mimeType })
      return Response.json({ document: asset })
    }

    if (url.pathname.includes('/data/query/production')) {
      return Response.json({ result: null })
    }

    if (url.pathname.includes('/data/mutate/production')) {
      return Response.json({ transactionId: 'browser-fixture-transaction', results: [] })
    }

    return Response.json({ message: `Unexpected fixture route: ${url.pathname}` }, { status: 404 })
  }

  return { assets, resolveFetch }
}

export function uploadFile(data: Buffer, name: string, mimetype = 'image/png') {
  return { data, mimetype, name, size: data.length }
}
