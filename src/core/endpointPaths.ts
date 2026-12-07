export const SANITY_STORAGE_NAMESPACE = 'sanity-storage'
const base = `/${SANITY_STORAGE_NAMESPACE}`

export const SANITY_STORAGE_PATHS = {
  uploadTickets: `${base}/upload/tickets`,
  uploadClaim: `${base}/upload/claim`,
  processing: `${base}/processing`,
  poster: `${base}/poster`,
  videoSource: `${base}/video/source`,
  usage: `${base}/usage`,
  syncWebhook: `${base}/sync/webhook`,
  syncReconcile: `${base}/sync/reconcile`,
  assetCleanupReconcile: `${base}/assets/reconcile`,
  workerUpload: `${base}/upload`,
} as const

export function mediaEndpointPath(
  path: `/${string}`,
  collection: string,
  id?: number | string
): `/${string}` {
  return `${path}/${encodeURIComponent(collection)}/${id === undefined ? ':id' : encodeURIComponent(String(id))}`
}

export function payloadApiPath(apiRoute: string, path: string): string {
  return `${apiRoute.replace(/\/+$/, '')}${path}`
}

const videoSourcePattern = new RegExp(`${SANITY_STORAGE_PATHS.videoSource}/[^/]+/[^/]+$`)

export function isVideoSourcePath(pathname: string): boolean {
  return videoSourcePattern.test(pathname)
}
