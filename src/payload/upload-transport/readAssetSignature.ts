import type { SanityClient } from '@sanity/client'
import { resolvePublicUrl } from '@/assets/delivery'
import type { SanityMediaDocument } from '@/assets/document'
import type { SanityAsset } from '@/sanity/assets'
import { fetchSanityOriginalImage, fetchSanityUpstreamAsset } from '@/sanity/cdn'

export async function readSanityAssetSignature(
  client: SanityClient,
  asset: SanityAsset,
  cdnBaseUrl?: string
): Promise<Uint8Array> {
  const image = asset._type === 'sanity.imageAsset'
  const url = resolvePublicUrl(
    { sanity: { asset }, sync: { status: 'available' } } as unknown as SanityMediaDocument,
    image ? {} : { cdnBaseUrl }
  )
  if (!url) throw new Error('Sanity asset has no safe URL for content validation.')
  const request = new AbortController()
  try {
    // An explicit signal also opts this partial read out of Next.js request deduplication.
    const init = {
      headers: { Range: 'bytes=0-31' },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]),
    }
    const response = image
      ? await fetchSanityOriginalImage(url, client.config().token, init)
      : await fetchSanityUpstreamAsset(url, { ...init, cdnBaseUrl })
    if (!response.ok || !response.body) {
      throw new Error('Sanity asset content could not be validated.')
    }

    const reader = response.body.getReader()
    const signature = new Uint8Array(32)
    let total = 0
    try {
      while (total < signature.length) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = value.subarray(0, signature.length - total)
        signature.set(chunk, total)
        total += chunk.byteLength
      }
    } finally {
      // Other consumers of a cloned response can keep cancellation pending.
      void reader.cancel().catch(() => undefined)
    }

    if (total === 0) throw new Error('Sanity asset content is empty.')
    return signature.subarray(0, total)
  } finally {
    request.abort()
  }
}
