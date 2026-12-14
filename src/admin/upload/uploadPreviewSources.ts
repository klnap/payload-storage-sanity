import { formatAdminURL } from 'payload/shared'
import { applyImageParams } from '@/assets/delivery'
import type { SanityMediaDocument } from '@/assets/document'
import { mediaEndpointPath, SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import { getSanityAssetMetadata } from '@/sanity/assets'
import { isPersistedHttpUrl, isSanityCompatibleHost } from '@/sanity/cdn'
import { documentFormat } from './preview/documentPreview'
import { resolveSanityVideoUrl } from './videoUrl'

type MediaData = Record<string, unknown>

const previewMimes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/svg+xml',
])

/** The saved image of a media document as the Admin previews it. */
export function resolveSavedImage({
  cdnBaseUrl,
  data,
  mime,
}: {
  cdnBaseUrl?: string
  data: MediaData | undefined
  mime: string
}) {
  const url = data?.url
  const safeUrl =
    isPersistedHttpUrl(url) ||
    (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.includes('\\'))
  const original = safeUrl && previewMimes.has(mime) ? (url as string) : undefined
  const isSVG =
    mime === 'image/svg+xml' || /\.svg(?:$|[?#\s])/i.test(`${data?.filename ?? ''} ${url ?? ''}`)
  const lqip =
    getSanityAssetMetadata(data as SanityMediaDocument)?.lqip?.trim() ||
    (typeof data?.lqip === 'string' ? data.lqip : undefined) ||
    (typeof data?.thumbnailURL === 'string' ? data.thumbnailURL : undefined)
  const sanityHosted = original ? isSanityCompatibleHost(original, { cdnBaseUrl }) : false
  const previewSrc =
    original && mime !== 'image/svg+xml' && sanityHosted
      ? applyImageParams(original, {
          width: 1920,
          height: 1200,
          fit: 'max',
          autoFormat: mime !== 'image/gif',
        })
      : original
  return {
    /** The saved image for the crop editor: only Sanity-hosted originals are editable. */
    editorSource: sanityHosted ? original : undefined,
    isSVG,
    lqip,
    previewSrc,
    safeUrl,
    url,
  }
}

/** The URL the Admin plays for a saved video: the plugin's source endpoint when enabled, else the CDN. */
export function resolveSavedVideoUrl({
  apiRoute,
  assetId,
  cdnBaseUrl,
  collectionSlug,
  data,
  documentId,
  mime,
  serveSource,
}: {
  apiRoute: string
  assetId: string | null | undefined
  cdnBaseUrl?: string
  collectionSlug: string
  data: MediaData | undefined
  documentId: number | string | undefined
  mime: string
  serveSource: boolean
}) {
  if (
    serveSource &&
    documentId != null &&
    assetId?.startsWith('file-') &&
    mime.startsWith('video/')
  ) {
    const path = mediaEndpointPath(SANITY_STORAGE_PATHS.videoSource, collectionSlug, documentId)
    return `${formatAdminURL({ apiRoute, path })}?${new URLSearchParams({ asset: assetId })}`
  }
  return resolveSanityVideoUrl(data?.url, cdnBaseUrl)
}

/** What a non-image, non-video file offers for preview and download in the Admin. */
export function resolveDocumentPreview({
  links,
  localSrc,
  mime,
  selectedFile,
  origin,
  storedFilename,
}: {
  /** Saved document links, absent for a newly selected file. */
  links: { preview: string; download: string } | undefined
  localSrc: string | undefined
  mime: string
  selectedFile: File | undefined
  origin?: string
  /** The saved name, or the label that stands in for it. */
  storedFilename: string
}) {
  const filename = selectedFile?.name || storedFilename
  const previewSrc = links?.preview ?? localSrc
  const format =
    (links || selectedFile) &&
    documentFormat(
      selectedFile?.type || mime,
      filename.includes('.') ? filename : previewSrc ? new URL(previewSrc).pathname : filename
    )
  return {
    filename,
    previewSrc,
    downloadSrc: format === 'pdf' ? undefined : (links?.download ?? localSrc),
    format: format || undefined,
    show: Boolean(previewSrc && format),
    /** Cross-origin previews can also be opened in a new tab. */
    openHref:
      format !== 'pdf' && links && origin && new URL(links.preview).origin !== origin
        ? links.preview
        : undefined,
  }
}
