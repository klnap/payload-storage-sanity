import { resolvePublicUrl } from '@/assets/delivery'
import type { SanityMediaDocument } from '@/assets/document'
import type { SanityAsset } from '@/sanity/assets'
import { fetchSanityUpstreamAsset } from '@/sanity/cdn'

export async function readSanityAssetSignature(
  asset: SanityAsset,
  cdnBaseUrl?: string
): Promise<Uint8Array> {
  const url = resolvePublicUrl(
    { sanity: { asset }, sync: { status: 'available' } } as unknown as SanityMediaDocument,
    { cdnBaseUrl }
  )
  if (!url) throw new Error('Sanity asset has no safe URL for content validation.')
  const response = await fetchSanityUpstreamAsset(url, {
    cdnBaseUrl,
    headers: { Range: 'bytes=0-31' },
  })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new Error('Sanity asset content could not be validated.')
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (total < 32) {
      const { done, value } = await reader.read()
      if (done || !value) break
      const chunk = value.subarray(0, 32 - total)
      chunks.push(chunk)
      total += chunk.byteLength
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }

  const signature = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    signature.set(chunk, offset)
    offset += chunk.byteLength
  }
  if (signature.length === 0) throw new Error('Sanity asset content is empty.')
  return signature
}
