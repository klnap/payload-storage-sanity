import { createHash } from 'node:crypto'
import { sanityStorage } from '@klnap/payload-storage-sanity'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { buildConfig } from 'payload'

const image = 'sanity.imageAsset'
const file = 'sanity.fileAsset'
const time = new Date(0).toISOString()

export const wide = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWM4w2AMRwzIHABsegf5AK00nwAAAABJRU5ErkJggg==',
  'base64'
)
export const crop = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  'base64'
)

async function mockSanity(input, init) {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const isImage = url.pathname.includes('/assets/images/')
  const isFile = url.pathname.includes('/assets/files/')
  if (isImage || isFile) {
    const bytes = Buffer.from(await new Response(init?.body ?? input.body).arrayBuffer())
    const hash = createHash('sha1').update(bytes).digest('hex')
    const width = isImage ? bytes.readUInt32BE(16) : null
    const height = isImage ? bytes.readUInt32BE(20) : null
    const extension = isImage ? 'png' : 'mp4'
    const stem = isImage ? `${hash}-${width}x${height}` : hash
    const id = `${(isImage ? 'image-' : 'file-') + stem}-${extension}`
    const path = `${isImage ? 'images' : 'files'}/demo/test/${stem}.${extension}`
    return Response.json({
      document: {
        _id: id,
        _type: isImage ? image : file,
        _rev: 'fixture-1',
        _createdAt: time,
        _updatedAt: time,
        assetId: hash,
        sha1hash: hash,
        extension,
        mimeType: isImage ? 'image/png' : 'video/mp4',
        path,
        size: bytes.length,
        url: `https://cdn.sanity.io/${path}`,
        metadata: isImage
          ? { dimensions: { width, height, aspectRatio: width / height } }
          : { duration: 1 },
      },
    })
  }
  return Response.json({ result: null })
}

const signedIn = ({ req }) => Boolean(req.user)
export function fixtureConfig(connectionString, push = false) {
  return buildConfig({
    secret: 'local-fixture-not-a-production-secret',
    admin: { user: 'users' },
    db: postgresAdapter({ idType: 'uuid', pool: { connectionString }, push }),
    collections: [
      { slug: 'users', auth: true, fields: [] },
      {
        slug: 'media',
        upload: true,
        access: { create: signedIn, update: signedIn, delete: signedIn },
        fields: [],
      },
      { slug: 'articles', fields: [{ name: 'cover', type: 'relationship', relationTo: 'media' }] },
    ],
    plugins: [
      sanityStorage({
        projectId: 'demo',
        dataset: 'test',
        token: 'fixture-token',
        folders: false,
        collections: { media: true },
        resolveFetch: () => mockSanity,
      }),
    ],
  })
}
