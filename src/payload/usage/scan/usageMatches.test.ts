import { describe, expect, test } from 'bun:test'
import type { MediaUsageEntry } from '../report/assetUsageEntry'
import { compareUsageEntries, createUsageMatches } from './usageMatches'

function entry(overrides: Partial<MediaUsageEntry> = {}): MediaUsageEntry {
  return {
    type: 'collection',
    id: 1,
    title: 'Doc',
    name: 'Posts',
    collectionSlug: 'posts',
    collectionLabel: 'Post',
    fieldPath: 'hero',
    fieldLabel: 'Hero',
    referenceLayer: 'published',
    adminPath: '/admin/collections/posts/1',
    ...overrides,
  }
}

describe('createUsageMatches', () => {
  test('keeps one entry per document, field and layer', () => {
    const matches = createUsageMatches(false)
    matches.add(entry())
    matches.add(entry())
    matches.add(entry({ referenceLayer: 'draft' }))
    expect(matches.entries.map((item) => item.referenceLayer)).toEqual(['published', 'draft'])
  })

  test('replaces a document-level duplicate with the version-level match in place', () => {
    const matches = createUsageMatches(false)
    matches.add(entry({ id: 1 }))
    matches.add(entry({ id: 2 }))
    matches.add(entry({ id: 1, versionId: 'v8' }))
    matches.add(entry({ id: 1, versionId: 'v9' }))
    expect(matches.entries.map((item) => [item.id, item.versionId])).toEqual([
      [1, 'v8'],
      [2, undefined],
    ])
  })

  test('stops only after the first match when stopOnFirstMatch is set', () => {
    const matches = createUsageMatches(true)
    expect(matches.shouldStop()).toBe(false)
    matches.add(entry())
    expect(matches.shouldStop()).toBe(true)
    expect(createUsageMatches(false).shouldStop()).toBe(false)
  })

  test('fails visibly past the result limit', () => {
    const matches = createUsageMatches(false)
    for (let index = 0; index < 10_000; index += 1) {
      matches.add(entry({ id: index }))
    }
    expect(() => matches.add(entry({ id: 10_000 }))).toThrow(
      'Media usage scan exceeded the supported result limit'
    )
  })
})

describe('compareUsageEntries', () => {
  test('orders collections before globals, then by title and field label', () => {
    const sorted = [
      entry({ type: 'global', title: 'Site' }),
      entry({ title: 'Zebra', fieldLabel: 'B' }),
      entry({ title: 'Alpha', fieldLabel: 'B' }),
      entry({ title: 'Alpha', fieldLabel: 'A' }),
    ].sort(compareUsageEntries)
    expect(sorted.map((item) => `${item.type}:${item.title}:${item.fieldLabel}`)).toEqual([
      'collection:Alpha:A',
      'collection:Alpha:B',
      'collection:Zebra:B',
      'global:Site:Hero',
    ])
  })
})
