import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sanityStorage } from '@klnap/payload-storage-sanity'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { buildConfig } from 'payload'
import { readCloudflareTransport, requiredEnv, requireSanityUploadSettings } from './cloudflareEnv'
import { Articles } from './collections/Articles'
import { Media } from './collections/Media'
import { Users } from './collections/Users'
import { FrontendPlayground } from './globals/FrontendPlayground'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const serverURL = process.env.PAYLOAD_SERVER_URL ?? 'http://127.0.0.1:4700'
const transport = readCloudflareTransport()
if (transport) {
  const url = URL.parse(serverURL)
  if (
    !url ||
    url.origin !== serverURL ||
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    !url.port ||
    url.port === '0'
  ) {
    throw new Error(
      'Set PAYLOAD_SERVER_URL to the local Payload origin, for example http://127.0.0.1:4700.'
    )
  }
}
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
      admin: { videoPlayer: 'next-video', previewSize: 'medium' },
      uploadMaxSize: { default: 100 * 1024 * 1024 },
    }),
  ],
  secret: requiredEnv('PAYLOAD_SECRET'),
  serverURL,
  typescript: { outputFile: path.resolve(dirname, 'payload-types.ts') },
})
