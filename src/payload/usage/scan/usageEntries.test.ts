import { describe, expect, test } from 'bun:test'
import type { TypeWithID } from 'payload'
import { documentTitle, versionReferenceLayer } from './usageEntries'

describe('documentTitle', () => {
  test('prefers the name, then the original filename, then the configured title field', () => {
    const titled = { id: 7, name: 'Hero', originalFilename: 'hero.jpg', headline: 'Head' }
    expect(documentTitle(titled as TypeWithID, 'headline')).toBe('Hero')

    const withFile = { id: 7, originalFilename: 'hero.jpg', headline: 'Head' }
    expect(documentTitle(withFile as TypeWithID, 'headline')).toBe('hero.jpg')

    const withTitle = { id: 7, headline: 'Head' }
    expect(documentTitle(withTitle as TypeWithID, 'headline')).toBe('Head')
  })

  test('falls back to the document ID, then to a generic label', () => {
    expect(documentTitle({ id: 42 } as TypeWithID, 'id')).toBe('42')
    expect(documentTitle({ id: null } as unknown as TypeWithID, 'id')).toBe('Document')
  })
})

describe('versionReferenceLayer', () => {
  test('reads a plain status as the layer', () => {
    expect(versionReferenceLayer({ _status: 'published' }, [])).toBe('published')
    expect(versionReferenceLayer({ _status: 'draft' }, [])).toBe('draft')
  })

  test('reads a localized status with any locale that is published or draft', () => {
    const status = { pl: 'draft', en: 'published' }
    expect(versionReferenceLayer({ _status: status }, ['pl', 'en'])).toBe('published')
    expect(versionReferenceLayer({ _status: { pl: 'draft' } }, ['pl', 'en'])).toBe('draft')
  })

  test('falls back to the generic version layer when no status is readable', () => {
    expect(versionReferenceLayer({}, ['en'])).toBe('version')
    expect(versionReferenceLayer(null, ['en'])).toBe('version')
  })
})
