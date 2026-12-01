import type { Endpoint } from 'payload'
import type { SanityMediaDocument } from '@/assets/document'
import { mediaEndpointPath, SANITY_STORAGE_PATHS } from '@/core/endpointPaths'
import { getSanityAssetFromMedia, getSanityAssetId } from '@/sanity/assets'
import { fetchSanityUpstreamAsset } from '@/sanity/cdn'
import { resolvePublicUrl } from '../../assets/delivery/resolvePublicUrl'

export function createVideoSourceEndpoint({
  collection,
  projectId,
  dataset,
  cdnBaseUrl,
}: {
  collection: string
  projectId: string
  dataset: string
  cdnBaseUrl?: string
}): Endpoint {
  return {
    method: 'get',
    path: mediaEndpointPath(SANITY_STORAGE_PATHS.videoSource, collection),
    handler: async (req) => {
      if (!req.user) return new Response('Sign in to view this video.', { status: 401 })
      const id = req.routeParams?.id
      if (typeof id !== 'string' && typeof id !== 'number') {
        return new Response('Video not found.', { status: 404 })
      }
      const doc = (await req.payload.findByID({
        collection,
        id,
        depth: 0,
        disableErrors: true,
        overrideAccess: false,
        req,
      })) as SanityMediaDocument | null
      const asset = getSanityAssetFromMedia(doc)
      const expectedAsset = req.searchParams?.get('asset')
      const path = asset?.path
      const type = doc?.mimeType
      if (
        !doc ||
        asset?._type !== 'sanity.fileAsset' ||
        (expectedAsset && expectedAsset !== getSanityAssetId(doc)) ||
        typeof type !== 'string' ||
        !/^video\/[\w.+-]+$/i.test(type) ||
        typeof path !== 'string' ||
        !path.startsWith(`files/${projectId}/${dataset}/`) ||
        !/^files\/[a-z0-9-]+\/[a-z0-9_-]+\/[a-z0-9][a-z0-9._-]*\.[a-z0-9]+$/i.test(path)
      ) {
        return new Response('Video not found.', { status: 404 })
      }
      const upstream = resolvePublicUrl(doc, { cdnBaseUrl })
      if (!upstream) return new Response('Video unavailable.', { status: 404 })

      const range = req.headers.get('range')
      if (range && !/^bytes=(?:[0-9]{1,16}-[0-9]{0,16}|-[0-9]{1,16})$/i.test(range)) {
        return new Response(null, { status: 416 })
      }
      try {
        const response = await fetchSanityUpstreamAsset(upstream, {
          cdnBaseUrl,
          headers: { 'Accept-Encoding': 'identity', ...(range ? { Range: range } : {}) },
          signal: req.signal,
        })
        const headers = new Headers({
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        })
        const contentRange = response.headers.get('content-range')
        if (response.status === 416) {
          await response.body?.cancel()
          if (contentRange && /^bytes \*\/\d+$/.test(contentRange)) {
            headers.set('Content-Range', contentRange)
          }
          return new Response(null, { status: 416, headers })
        }
        const upstreamType = response.headers.get('content-type')?.split(';')[0]?.trim()
        if (
          !response.body ||
          (response.status !== 200 && response.status !== 206) ||
          (response.status === 206 &&
            (!contentRange || !/^bytes \d+-\d+\/\d+$/.test(contentRange))) ||
          (upstreamType &&
            !/^video\/[\w.+-]+$/i.test(upstreamType) &&
            upstreamType !== 'application/octet-stream')
        ) {
          await response.body?.cancel()
          return new Response('Could not load video from storage.', { status: 502 })
        }
        headers.set('Content-Type', type)
        if (contentRange && response.status === 206) headers.set('Content-Range', contentRange)
        if (response.headers.get('accept-ranges') === 'bytes' || response.status === 206) {
          headers.set('Accept-Ranges', 'bytes')
        }
        const length = response.headers.get('content-length')
        if (length && /^\d+$/.test(length) && !response.headers.get('content-encoding')) {
          headers.set('Content-Length', length)
        }
        return new Response(response.body, { headers, status: response.status })
      } catch {
        return new Response('Could not reach video storage.', { status: 502 })
      }
    },
  }
}
