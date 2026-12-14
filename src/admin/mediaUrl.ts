/** A site-relative path or an http(s) URL without credentials or control characters. */
export function safeMediaUrl(value: unknown) {
  const url = typeof value === 'string' ? value.trim() : ''
  if (!url || /[\p{Cc}\\]/u.test(url)) return undefined
  if (url.startsWith('/') && !url.startsWith('//')) return url
  if (!/^https?:\/\//i.test(url)) return undefined
  try {
    const parsed = new URL(url)
    return !parsed.username && !parsed.password ? url : undefined
  } catch {
    return undefined
  }
}
