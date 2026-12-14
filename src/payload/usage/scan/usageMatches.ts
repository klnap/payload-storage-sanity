import type { MediaUsageEntry } from '../report/assetUsageEntry'

// The existing array response cannot stream; fail visibly instead of retaining unbounded results.
const MAX_USAGE_RESULTS = 10_000

export type UsageMatches = {
  readonly entries: MediaUsageEntry[]
  add(entry: MediaUsageEntry): void
  /** True once `stopOnFirstMatch` has a result, so scans return without reading further. */
  shouldStop(): boolean
}

function usageEntryKey(entry: MediaUsageEntry): string {
  return `${entry.type}:${entry.collectionSlug}:${String(entry.id)}:${entry.fieldPath}:${entry.referenceLayer}`
}

/** Collects entries once per document, field and layer. A version match replaces a document-level duplicate. */
export function createUsageMatches(stopOnFirstMatch: boolean): UsageMatches {
  const entries: MediaUsageEntry[] = []
  const indexByKey = new Map<string, number>()
  return {
    entries,
    add(entry) {
      const key = usageEntryKey(entry)
      const index = indexByKey.get(key)
      if (index !== undefined) {
        const existing = entries[index]
        if (existing && !existing.versionId && entry.versionId) entries[index] = entry
        return
      }
      if (entries.length >= MAX_USAGE_RESULTS) {
        throw new Error('Media usage scan exceeded the supported result limit')
      }
      indexByKey.set(key, entries.length)
      entries.push(entry)
    },
    shouldStop: () => stopOnFirstMatch && entries.length > 0,
  }
}

/** Collections before globals, then by title, then by field label. */
export function compareUsageEntries(a: MediaUsageEntry, b: MediaUsageEntry): number {
  if (a.type !== b.type) {
    return a.type === 'collection' ? -1 : 1
  }
  const byName = a.title.localeCompare(b.title)
  if (byName !== 0) return byName
  return a.fieldLabel.localeCompare(b.fieldLabel)
}
