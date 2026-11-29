import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { sanityStorage } from '@klnap/payload-storage-sanity'
import { cloudflareTransport } from '@klnap/payload-storage-sanity/cloudflare-transport'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildConfig } from 'payload'
import sharp from 'sharp'
import { Articles } from './collections/Articles'
import { Media } from './collections/Media'
import { Users } from './collections/Users'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const requiredEnv = (name: string): string => {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Set ${name} in examples/payload-sandbox/.env.local`)
  return value
}

const workerUrl = process.env.SANITY_UPLOAD_WORKER_URL?.trim()
const uploadSecret = process.env.SANITY_UPLOAD_SECRET?.trim()
if (Boolean(workerUrl) !== Boolean(uploadSecret)) {
  throw new Error(
    'Set both SANITY_UPLOAD_WORKER_URL and SANITY_UPLOAD_SECRET, or leave both empty.'
  )
}

const uploadTransport =
  workerUrl && uploadSecret
    ? { transport: cloudflareTransport({ workerUrl, secret: uploadSecret }) }
    : undefined

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: { baseDir: path.resolve(dirname) },
  },
  collections: [Users, Media, Articles],
  db: postgresAdapter({
    pool: { connectionString: requiredEnv('DATABASE_URL') },
  }),
  editor: lexicalEditor(),
  plugins: [
    sanityStorage({
      projectId: requiredEnv('SANITY_PROJECT_ID'),
      dataset: requiredEnv('SANITY_DATASET'),
      token: requiredEnv('SANITY_API_TOKEN'),
      collections: {
        media: {
          disablePayloadAccessControl: false,
        },
      },
      uploadMaxSize: { default: 100 * 1024 * 1024 },
      ...(uploadTransport ? { upload: uploadTransport } : {}),
    }),
  ],
  secret: requiredEnv('PAYLOAD_SECRET'),
  serverURL: process.env.PAYLOAD_SERVER_URL ?? 'http://localhost:3000',
  sharp,
  typescript: { outputFile: path.resolve(dirname, 'payload-types.ts') },
})
