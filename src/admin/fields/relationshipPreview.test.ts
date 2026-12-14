import { describe, expect, test } from 'bun:test'
import {
  absoluteURL,
  matchPreviewRows,
  type PreviewRow,
  selectedAssets,
} from './relationshipPreview'

const el = {} as HTMLElement
const row = (url: string, filename: string): PreviewRow => ({
  node: el,
  filenameNode: null,
  key: 1,
  url,
  filename,
})
const asset = (collection: string, filename: string, url: string, mimeType = 'image/jpeg') => ({
  collection,
  doc: { id: filename, filename, mimeType, url },
  url: new URL(url),
})

describe('selectedAssets', () => {
  test('reads single, has-many and polymorphic values and drops invalid or disallowed ones', () => {
    expect(selectedAssets(5, 'media')).toEqual([{ collection: 'media', id: '5' }])
    expect(selectedAssets([{ id: 'a' }, 'b', ''], 'media')).toEqual([
      { collection: 'media', id: 'a' },
      { collection: 'media', id: 'b' },
    ])
    expect(
      selectedAssets(
        [
          { relationTo: 'media', value: { id: 1 } },
          { relationTo: 'other', value: 2 },
        ],
        ['media', 'docs']
      )
    ).toEqual([{ collection: 'media', id: '1' }])
    expect(selectedAssets(null, 'media')).toEqual([])
  })
})

describe('absoluteURL', () => {
  test('keeps http(s) URLs without credentials and resolves relative ones', () => {
    expect(absoluteURL('/a.jpg', 'https://admin.test')?.href).toBe('https://admin.test/a.jpg')
    expect(absoluteURL('javascript:alert(1)', 'https://admin.test')).toBeUndefined()
    expect(absoluteURL('https://u:p@x.test/a.jpg')).toBeUndefined()
    expect(absoluteURL(undefined)).toBeUndefined()
  })
})

describe('matchPreviewRows', () => {
  const a = asset('media', 'a.jpg', 'https://x.test/a.jpg')
  const b = asset('media', 'b.mp4', 'https://x.test/b.mp4', 'video/mp4')

  test('matches by Payload link and file name, not by display order', () => {
    const [first, second] = matchPreviewRows(
      [row('https://x.test/b.mp4', 'b.mp4'), row('https://x.test/a.jpg', 'a.jpg')],
      [a, b],
      undefined
    )
    expect(first?.asset).toBe(b)
    expect(first?.media).toBe('video')
    expect(second?.asset).toBe(a)
  })

  test('falls back to display order only when the link is ambiguous', () => {
    const same = [
      asset('media', 'x.jpg', 'https://x.test/x.jpg'),
      asset('media', 'x.jpg', 'https://x.test/x.jpg'),
    ]
    const [first, second] = matchPreviewRows(
      [row('https://x.test/x.jpg', 'x.jpg'), row('https://x.test/x.jpg', 'x.jpg')],
      same,
      undefined
    )
    expect(first?.asset).toBe(same[0])
    expect(second?.asset).toBe(same[1])
  })

  test('leaves unmatched rows without an asset and respects the enabled collections', () => {
    const [unmatched] = matchPreviewRows([row('https://x.test/z.jpg', 'z.jpg')], [a, b], undefined)
    expect(unmatched?.asset).toBeUndefined()
    const [disabled] = matchPreviewRows([row('https://x.test/a.jpg', 'a.jpg')], [a], ['other'])
    expect(disabled?.enabled).toBe(false)
  })
})
