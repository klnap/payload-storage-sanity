import { describe, expect, test } from 'bun:test'
import type { MediaUsageEntry } from '@/payload/usage'
import { referenceRows } from './referenceRows'

const post: MediaUsageEntry = {
  type: 'collection',
  collectionSlug: 'posts',
  collectionLabel: 'Post',
  name: 'Post',
  id: 721,
  title: 'Alpine',
  fieldPath: 'hero.cover',
  fieldLabel: 'Banner',
  referenceLayer: 'published',
  adminPath: '/admin/collections/posts/721',
}
const author: MediaUsageEntry = {
  ...post,
  collectionSlug: 'authors',
  collectionLabel: 'Author',
  name: 'Author',
  id: 'a-42',
  title: 'Sam',
  fieldPath: 'avatar',
  fieldLabel: 'Avatar',
  referenceLayer: 'draft',
  adminPath: '/admin/collections/authors/a-42',
}
const header: MediaUsageEntry = {
  ...post,
  type: 'global',
  collectionSlug: 'header',
  collectionLabel: 'Header',
  name: 'Header',
  id: 'header',
  title: 'Header',
  fieldPath: 'logo',
  fieldLabel: 'Logo',
  adminPath: '/admin/globals/header',
}
const rows = [header, post, author]
const status = (layer: MediaUsageEntry['referenceLayer']) =>
  layer === 'draft' ? 'Szkic' : 'Opublikowany'

describe('media reference rows', () => {
  test('searches hidden IDs, field paths, display labels and localized statuses', () => {
    for (const query of ['721', 'hero.cover', ' BANNER ']) {
      expect(referenceRows(rows, query, 'field', 'asc', status)).toEqual([post])
    }
    for (const query of ['a-42', 'szkic', 'Author']) {
      expect(referenceRows(rows, query, 'document', 'asc', status)).toEqual([author])
    }
  })

  test('sorts by type then label, title, display field or translated status without mutating input', () => {
    expect(referenceRows(rows, '', 'collectionGlobal', 'asc', status)).toEqual([
      author,
      post,
      header,
    ])
    expect(referenceRows(rows, '', 'collectionGlobal', 'desc', status)).toEqual([
      header,
      post,
      author,
    ])
    expect(referenceRows(rows, '', 'document', 'asc', status)).toEqual([post, header, author])
    expect(referenceRows(rows, '', 'field', 'desc', status)).toEqual([header, post, author])
    expect(referenceRows(rows, '', 'status', 'desc', status)).toEqual([author, header, post])
    expect(rows).toEqual([header, post, author])
  })
})
