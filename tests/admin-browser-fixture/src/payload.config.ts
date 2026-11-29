import { postgresAdapter } from '@payloadcms/db-postgres'
import { sanityStorage } from '@klnap/payload-storage-sanity'
import { buildConfig } from 'payload'
import { createSanityFixture } from './sanityFixture.js'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL must point to a disposable PostgreSQL database.')

const sanity = createSanityFixture()
const plugin = sanityStorage({
  projectId: 'demo',
  dataset: 'production',
  token: 'fixture-only-sanity-token',
  collections: { media: true },
  resolveFetch: sanity.resolveFetch,
})

export default buildConfig(
  plugin({
    secret: process.env.PAYLOAD_SECRET ?? 'fixture-secret-do-not-use-in-production',
    serverURL: process.env.FIXTURE_URL ?? 'http://localhost:3100',
    db: postgresAdapter({ pool: { connectionString: databaseUrl }, push: true }),
    collections: [
      {
        slug: 'users',
        auth: true,
        access: { read: () => true },
        fields: [],
      },
      {
        slug: 'media',
        upload: { disableLocalStorage: true },
        admin: { useAsTitle: 'filename' },
        access: { read: () => true },
        fields: [{ name: 'caption', type: 'text' }],
      },
    ],
    typescript: { autoGenerate: false },
  } as never) as never
)
