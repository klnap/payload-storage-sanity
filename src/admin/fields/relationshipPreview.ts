import type { UploadFieldClientProps } from 'payload'
import { mediaTypeFromMimeType } from '@/core/asset-kind'

export type SelectedAsset = { collection: string; id: string }
export type PreviewDocument = {
  id: string | number
  filename?: string
  height?: number
  mimeType?: string
  thumbnailURL?: string
  url?: string
  width?: number
}

export type PreviewRow = {
  node: HTMLElement
  openIconSlot?: HTMLElement | null
  drag?: HTMLElement | null
  filenameNode: HTMLElement | null
  sortableItem?: HTMLElement | null
  url?: string
  filename?: string
  key: number
}

export function selectedAssets(
  value: unknown,
  relationTo: UploadFieldClientProps['field']['relationTo']
) {
  const allowed = Array.isArray(relationTo) ? relationTo : [relationTo]
  return (Array.isArray(value) ? value : [value]).flatMap((selection): SelectedAsset[] => {
    const relation = selection && typeof selection === 'object' && 'relationTo' in selection
    const collection = relation ? selection.relationTo : allowed[0]
    const selected = relation && 'value' in selection ? selection.value : selection
    const id = selected && typeof selected === 'object' && 'id' in selected ? selected.id : selected
    return typeof collection === 'string' &&
      allowed.includes(collection) &&
      (typeof id === 'number' || (typeof id === 'string' && id.length > 0))
      ? [{ collection, id: String(id) }]
      : []
  })
}

export function absoluteURL(input: unknown, base?: string): URL | undefined {
  if (typeof input !== 'string' || !input) return
  try {
    const url = new URL(
      input,
      base || (typeof document === 'undefined' ? undefined : document.baseURI)
    )
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url
  } catch {
    return
  }
}

type MatchableAsset = { collection: string; doc?: PreviewDocument; url?: URL }

/**
 * Pairs each row Payload rendered with the document it shows. Payload's own row (its link and file
 * name) wins over display order, so a reload never shows a stale preview.
 */
export function matchPreviewRows(
  rows: readonly PreviewRow[],
  assets: readonly MatchableAsset[],
  previewCollections: readonly string[] | undefined
) {
  return rows.map((row, index) => {
    const matches = assets.filter(({ url }) => url?.href && url.href === row.url)
    const named = matches.filter(({ doc }) => doc?.filename === row.filename)
    const candidates = named.length ? named : matches
    const ordered = rows.length === assets.length ? assets[index] : undefined
    const asset =
      candidates.length === 1
        ? candidates[0]
        : ordered && candidates.includes(ordered)
          ? ordered
          : undefined
    const collection = (asset ?? ordered)?.collection
    const enabled = !collection || !previewCollections || previewCollections.includes(collection)
    const media = mediaTypeFromMimeType(
      typeof asset?.doc?.mimeType === 'string' ? asset.doc.mimeType : undefined
    )
    return { row, asset, enabled, media }
  })
}
