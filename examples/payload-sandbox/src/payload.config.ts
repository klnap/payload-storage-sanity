import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sanityStorage } from '@klnap/payload-storage-sanity'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { buildConfig } from 'payload'
import sharp from 'sharp'
import { Articles } from './collections/Articles'
import { Media } from './collections/Media'
import { Users } from './collections/Users'
import { FrontendPlayground } from './globals/FrontendPlayground'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const requiredEnv = (name: string): string => {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Set ${name} in examples/payload-sandbox/.env.local`)
  return value
}

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: { baseDir: path.resolve(dirname) },
  },
  collections: [Users, Media, Articles],
  globals: [FrontendPlayground],
  // Next listens on 127.0.0.1, while the documented local URL uses localhost.
  // Payload validates cookie-authenticated requests against its CSRF origins;
  // allow both loopback hostnames so either local URL keeps the session intact.
  csrf: ['http://127.0.0.1:3000'],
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
      projectId: requiredEnv('SANITY_PROJECT_ID'),
      dataset: requiredEnv('SANITY_DATASET'),
      token: requiredEnv('SANITY_API_TOKEN'),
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
  serverURL: process.env.PAYLOAD_SERVER_URL ?? 'http://localhost:3000',
  sharp,
  typescript: { outputFile: path.resolve(dirname, 'payload-types.ts') },
})
