function sanityMetadata(doc: Record<string, unknown>) {
  const sanity = doc.sanity
  const asset =
    sanity && typeof sanity === 'object' && !Array.isArray(sanity)
      ? Reflect.get(sanity, 'asset')
      : undefined
  const metadata =
    asset && typeof asset === 'object' && !Array.isArray(asset)
      ? Reflect.get(asset, 'metadata')
      : undefined
  return metadata && typeof metadata === 'object' ? metadata : undefined
}

/** Reads the optional LQIP from payload-storage-sanity's persisted asset shape. */
export function getSanityLqip(doc: Record<string, unknown>) {
  const metadata = sanityMetadata(doc)
  const lqip = metadata ? Reflect.get(metadata, 'lqip') : undefined

  return typeof lqip === 'string' ? lqip.trim() : ''
}

/** Reads Sanity's alpha flag; `undefined` means the asset metadata does not say. */
export function getSanityHasAlpha(doc: Record<string, unknown>) {
  const metadata = sanityMetadata(doc)
  const hasAlpha = metadata ? Reflect.get(metadata, 'hasAlpha') : undefined
  return typeof hasAlpha === 'boolean' ? hasAlpha : undefined
}
