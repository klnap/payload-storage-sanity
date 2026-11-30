/** Stored asset URLs are rendered as links: only http(s) targets are allowed. */
export function safeAssetHref(url: string): string | undefined {
  try {
    const { protocol, username, password } = new URL(url)
    return (protocol === 'https:' || protocol === 'http:') && !username && !password
      ? url
      : undefined
  } catch {
    return undefined
  }
}
