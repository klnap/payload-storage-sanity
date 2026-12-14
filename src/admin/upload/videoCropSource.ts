import { BlobSource, UrlSource } from 'mediabunny'
import { isVideoSourcePath } from '@/core/endpointPaths'
import { SANITY_STORAGE_I18N_KEYS as K } from '@/core/i18n'
import { MediaError } from '@/core/processing/error'

export type VideoSourceRequest = { type: 'file'; file: File } | { type: 'url'; url: string }

/** Remote sources must use HTTPS, or the same-origin video route, and carry no credentials. */
export function isAllowedVideoUrl(url: URL, origin: string) {
  const sameOriginVideoRoute = url.origin === origin && isVideoSourcePath(url.pathname)
  return (url.protocol === 'https:' || sameOriginVideoRoute) && !url.username && !url.password
}

export function createVideoSource(
  request: VideoSourceRequest,
  origin: () => string
): BlobSource | UrlSource {
  if (request.type === 'file' && request.file instanceof File) {
    return new BlobSource(request.file)
  }
  if (request.type === 'url') {
    const url = new URL(request.url)
    if (!isAllowedVideoUrl(url, origin())) throw new MediaError(K.videoCropUnsupportedUrl)
    return new UrlSource(url, {
      maxCacheSize: 32 * 1024 * 1024,
      parallelism: 2,
      getRetryDelay: (attempt) => (attempt <= 2 ? attempt : null),
      fetchFn: async (fetchRequest, init) => {
        try {
          const response = await fetch(fetchRequest, init)
          if (!response.ok) {
            await response.body?.cancel().catch(() => undefined)
            throw new MediaError(K.videoDownloadFailed)
          }
          return response
        } catch (error) {
          if (init?.signal?.aborted) throw error
          throw new MediaError(K.videoDownloadFailed)
        }
      },
    })
  }
  throw new MediaError(K.videoCropMissingFile)
}
