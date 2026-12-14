/** Reads uploaded image bytes without Sanity CDN delivery encoding. */
export function fetchSanityOriginalImage(
  url: string,
  token: string | undefined,
  init: RequestInit
): Promise<Response> {
  const target = new URL(url)
  if (
    target.origin !== 'https://cdn.sanity.io' ||
    target.username ||
    target.password ||
    !target.pathname.startsWith('/images/')
  )
    throw new Error('Sanity image has no safe URL for reading its original content.')

  target.search = '?dlRaw='
  target.hash = ''
  const headers = new Headers(init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  return fetch(target, { ...init, cache: 'no-store', headers, redirect: 'error' })
}
