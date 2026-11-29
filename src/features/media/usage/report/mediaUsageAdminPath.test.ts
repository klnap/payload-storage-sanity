import { describe, expect, test } from 'bun:test'
import type { SanitizedConfig } from 'payload'

import type { MediaUploadTarget } from '@/features/media/usage'
import { buildMediaUsageAdminPath } from '@/features/media/usage'

const config = {
  routes: { admin: '/admin' },
} as unknown as SanitizedConfig

describe('buildMediaUsageAdminPath', () => {
  test('global links to edit view', () => {
    const target: MediaUploadTarget = {
      type: 'global',
      collectionSlug: 'test',
      label: 'Test',
      fieldPath: 'image',
      fieldLabel: 'Image',
      hasMany: false,
    }
    expect(buildMediaUsageAdminPath({ config, target, documentId: 'test' })).toBe(
      '/admin/globals/test'
    )
  })

  test('collection links to document edit view', () => {
    const target: MediaUploadTarget = {
      type: 'collection',
      collectionSlug: 'posts',
      label: 'Posts',
      fieldPath: 'cover',
      fieldLabel: 'Cover',
      hasMany: false,
    }
    expect(buildMediaUsageAdminPath({ config, target, documentId: 7 })).toBe(
      '/admin/collections/posts/7'
    )
  })

  test('version links open the selected collection or global version', () => {
    const collection: MediaUploadTarget = {
      type: 'collection',
      collectionSlug: 'posts',
      label: 'Posts',
      fieldPath: 'cover',
      fieldLabel: 'Cover',
      hasMany: false,
    }
    const global: MediaUploadTarget = {
      type: 'global',
      collectionSlug: 'header',
      label: 'Header',
      fieldPath: 'cover',
      fieldLabel: 'Cover',
      hasMany: false,
    }

    expect(
      buildMediaUsageAdminPath({ config, target: collection, documentId: 7, versionId: 'v 1' })
    ).toBe('/admin/collections/posts/7?version=v%201')
    expect(
      buildMediaUsageAdminPath({ config, target: global, documentId: 'header', versionId: 9 })
    ).toBe('/admin/globals/header?version=9')
  })
})
