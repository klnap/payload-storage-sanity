import { createHash } from 'node:crypto'

const pngBytes =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
export const png = Buffer.from(pngBytes, 'base64')

type ImageAsset = {
  _id: string
  _type: 'sanity.imageAsset'
  _rev: string
  _createdAt: string
  _updatedAt: string
  assetId: string
  extension: 'png'
  mimeType: 'image/png'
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

export function createSanityFixture() {
  const assets = new Map<string, ImageAsset>()
  const bytesByHash = new Map<string, Buffer>()

  const resolveFetch = () => async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))

    if (url.hostname === 'cdn.sanity.io') {
      const hash = /([a-f0-9]{40})/.exec(url.pathname)?.[1]
      const bytes = hash ? bytesByHash.get(hash) : undefined
      return bytes
        ? new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } })
        : new Response(null, { status: 404 })
    }

    if (url.pathname.includes('/assets/images/production')) {
      const request = input instanceof Request ? input.clone() : undefined
      const body = init?.body ?? request?.body
      const bytes = body ? Buffer.from(await new Response(body).arrayBuffer()) : Buffer.alloc(0)
      const hash = createHash('sha1').update(bytes).digest('hex')
      const width = bytes.length >= 24 ? bytes.readUInt32BE(16) : 1
      const height = bytes.length >= 24 ? bytes.readUInt32BE(20) : 1
      const filename = `${hash}-${width}x${height}.png`
      const asset = assets.get(hash) ?? {
        _id: `image-${hash}-${width}x${height}-png`,
        _type: 'sanity.imageAsset' as const,
        _rev: 'fixture-rev-1',
        _createdAt: new Date(0).toISOString(),
        _updatedAt: new Date(0).toISOString(),
        assetId: hash.slice(0, 12),
        extension: 'png' as const,
        mimeType: 'image/png' as const,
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
      bytesByHash.set(hash, bytes)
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

export function uploadFile(data: Buffer, name: string) {
  return { data, mimetype: 'image/png', name, size: data.length }
}
