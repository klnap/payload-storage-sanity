import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sanityStorage } from '@klnap/payload-storage-sanity'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { buildConfig } from 'payload'
import {
  readCloudflareTransport,
  readSandboxServerURL,
  requiredEnv,
  requireSanityUploadSettings,
} from './cloudflareEnv'
import { Articles } from './collections/Articles'
import { Media } from './collections/Media'
import { Users } from './collections/Users'
import { FrontendPlayground } from './globals/FrontendPlayground'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const transport = readCloudflareTransport()
const serverURL = readSandboxServerURL(transport)
const sanity = transport
  ? requireSanityUploadSettings()
  : {
      projectId: requiredEnv('SANITY_PROJECT_ID'),
      dataset: requiredEnv('SANITY_DATASET'),
      token: requiredEnv('SANITY_API_TOKEN'),
    }

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: { baseDir: path.resolve(dirname) },
  },
  collections: [Users, Media, Articles],
  globals: [FrontendPlayground],
  csrf: [serverURL],
  db: postgresAdapter({
    pool: { connectionString: requiredEnv('DATABASE_URL') },
  }),
  editor: lexicalEditor(),
  localization: {
    locales: [
      { code: 'en', label: 'English' },
      { code: 'pl', label: 'Polish' },
    ],
    defaultLocale: 'en',
  },
  plugins: [
    sanityStorage({
      ...sanity,
      ...(transport ? { upload: { transport } } : {}),
      collections: {
        media: {
          disablePayloadAccessControl: false,
          populate: { preset: 'default' },
          localizedFields: [
            { name: 'caption', label: 'Caption' },
            { name: 'credit', label: 'Credit' },
          ],
        },
      },
      admin: {
        videoPlayer: 'next-video',
        previewSize: 'medium',
        usage: {
          // Explicit standard-plan baseline in decimal bytes. Confirm custom quotas in Sanity Manage.
          quotas: {
            assets: { bytes: 100_000_000_000 },
            bandwidth: { bytes: 100_000_000_000 },
          },
        },
      },
      uploadMaxSize: { default: 100 * 1024 * 1024 },
    }),
  ],
  secret: requiredEnv('PAYLOAD_SECRET'),
  serverURL,
  typescript: { outputFile: path.resolve(dirname, 'payload-types.ts') },
})
