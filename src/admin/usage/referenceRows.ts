import type { MediaUsageEntry } from '@/payload/usage'

export type SortColumn = 'collectionGlobal' | 'document' | 'field' | 'status'
export type SortOrder = 'asc' | 'desc'

export function referenceRows(
  usages: MediaUsageEntry[],
  search: string,
  column: SortColumn,
  order: SortOrder,
  layerLabel: (layer: MediaUsageEntry['referenceLayer']) => string
) {
  const query = search.trim().toLowerCase()
  const rows = query
    ? usages.filter((usage) =>
        [
          usage.type,
          usage.collectionLabel,
          usage.title,
          String(usage.id),
          usage.fieldLabel,
          usage.fieldPath,
          layerLabel(usage.referenceLayer),
        ].some((value) => value.toLowerCase().includes(query))
      )
    : [...usages]

  const direction = order === 'asc' ? 1 : -1
  return rows.sort((a, b) => {
    switch (column) {
      case 'collectionGlobal':
        return (
          direction *
          (a.type.localeCompare(b.type) || a.collectionLabel.localeCompare(b.collectionLabel))
        )
      case 'document':
        return direction * a.title.localeCompare(b.title)
      case 'field':
        return direction * a.fieldLabel.localeCompare(b.fieldLabel)
      default:
        return direction * layerLabel(a.referenceLayer).localeCompare(layerLabel(b.referenceLayer))
    }
  })
}
