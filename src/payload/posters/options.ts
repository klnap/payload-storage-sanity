import type { SanityClient } from '@sanity/client'
import type { SanityMediaFolderOption, SanityMediaFolders, UploadTransport } from '@/core/config'

export type PosterOptions = {
  cdnBaseUrl?: string
  client: SanityClient
  collectionSlug: string
  dataset: string
  folder?: SanityMediaFolderOption
  folders?: false | SanityMediaFolders
  maxSizeBytes: number
  projectId: string
  transport?: UploadTransport
}
