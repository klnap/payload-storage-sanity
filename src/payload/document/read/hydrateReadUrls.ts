import { resolveHydratedMediaUrls } from '@/assets/delivery'
import type { SanityMediaDocument } from '@/assets/document'

export function hydrateMediaOnRead(
  doc: SanityMediaDocument,
  cdnBaseUrl?: string
): SanityMediaDocument {
  const { url, thumbnailURL } = resolveHydratedMediaUrls(doc, cdnBaseUrl)

  return {
    ...doc,
    url,
    thumbnailURL,
  }
}
