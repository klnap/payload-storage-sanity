import { sanityStorage } from '@klnap/payload-storage-sanity'
import { cloudflareTransport } from '@klnap/payload-storage-sanity/cloudflare-transport'
import type { CollectionConfig } from 'payload'

const projectId = process.env.SANITY_PROJECT_ID!
const dataset = process.env.SANITY_DATASET!
const token = process.env.SANITY_API_TOKEN!
const workerUrl = process.env.SANITY_UPLOAD_WORKER_URL!
const uploadSecret = process.env.SANITY_UPLOAD_SECRET!

export const Media: CollectionConfig = {
  slug: 'media',
  upload: true,
  fields: [],
}

export const mediaStorage = sanityStorage({
  projectId,
  dataset,
  token,
  collections: { media: true },
})

export const documentedOperationsStorage = sanityStorage({
  projectId,
  dataset,
  token,
  collections: {
    media: {
      folder: {
        image: 'site/images',
        video: 'site/videos',
        audio: 'site/audio',
        file: 'site/files',
      },
    },
  },
  deleteSanityAssets: true,
})

export const documentedWorkerStorage = sanityStorage({
  projectId,
  dataset,
  token,
  collections: { media: true },
  upload: {
    transport: cloudflareTransport({
      workerUrl,
      secret: uploadSecret,
    }),
  },
})
