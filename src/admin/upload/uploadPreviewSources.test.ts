import { describe, expect, test } from 'bun:test'
import {
  resolveDocumentPreview,
  resolveSavedImage,
  resolveSavedVideoUrl,
} from './uploadPreviewSources'

const cdn = 'https://cdn.sanity.io/images/p/d/abc-800x600.jpg'

describe('resolveSavedImage', () => {
  test('sizes Sanity images for the preview and exposes the original to the editor', () => {
    const image = resolveSavedImage({ data: { url: cdn, filename: 'a.jpg' }, mime: 'image/jpeg' })
    expect(new URL(image.previewSrc ?? '').searchParams.get('w')).toBe('1920')
    expect(image.editorSource).toBe(cdn)
    expect(image.isSVG).toBe(false)
  })

  test('keeps SVGs and non-Sanity images untouched and uneditable', () => {
    const svg = resolveSavedImage({
      data: { url: 'https://cdn.sanity.io/images/p/d/a.svg' },
      mime: 'image/svg+xml',
    })
    expect(svg.isSVG).toBe(true)
    expect(svg.previewSrc).toBe('https://cdn.sanity.io/images/p/d/a.svg')
    const other = resolveSavedImage({
      data: { url: 'https://example.com/a.png' },
      mime: 'image/png',
    })
    expect(other.previewSrc).toBe('https://example.com/a.png')
    expect(other.editorSource).toBeUndefined()
  })

  test('refuses unsafe URLs and unknown types', () => {
    expect(
      resolveSavedImage({ data: { url: '//evil.test/a.png' }, mime: 'image/png' }).previewSrc
    ).toBeUndefined()
    expect(
      resolveSavedImage({ data: { url: cdn }, mime: 'application/pdf' }).previewSrc
    ).toBeUndefined()
  })

  test('falls back from metadata LQIP to the document LQIP and thumbnail', () => {
    expect(resolveSavedImage({ data: { lqip: 'data:a' }, mime: '' }).lqip).toBe('data:a')
    expect(resolveSavedImage({ data: { thumbnailURL: '/t.jpg' }, mime: '' }).lqip).toBe('/t.jpg')
  })
})

describe('resolveSavedVideoUrl', () => {
  const common = {
    apiRoute: '/api',
    assetId: 'file-abc' as string | null,
    collectionSlug: 'media',
    data: {},
    documentId: 7 as number | undefined,
    mime: 'video/mp4',
  }
  test('serves the source through the plugin endpoint only when enabled for a saved file asset', () => {
    const url = resolveSavedVideoUrl({ ...common, serveSource: true })
    expect(url).toContain('?asset=file-abc')
    expect(url).toContain('/media')
    expect(resolveSavedVideoUrl({ ...common, serveSource: false })).toBeUndefined()
    expect(
      resolveSavedVideoUrl({ ...common, serveSource: true, documentId: undefined })
    ).toBeUndefined()
    expect(
      resolveSavedVideoUrl({ ...common, serveSource: true, assetId: 'image-a' })
    ).toBeUndefined()
  })
})

describe('resolveDocumentPreview', () => {
  test('keeps the document preview available on the server before the browser origin is known', () => {
    const preview = resolveDocumentPreview({
      links: { preview: 'https://cdn.example.com/doc.pdf', download: '/download' },
      localSrc: undefined,
      mime: 'application/pdf',
      selectedFile: undefined,
      storedFilename: 'doc.pdf',
    })
    expect(preview.show).toBe(true)
    expect(preview.openHref).toBeUndefined()
  })

  const origin = 'https://admin.test'
  test('a saved PDF uses the browser viewer without duplicate toolbar links', () => {
    const preview = resolveDocumentPreview({
      links: {
        preview: 'https://cdn.sanity.io/files/p/d/a.pdf',
        download: 'https://cdn.sanity.io/files/p/d/a.pdf?dl=',
      },
      localSrc: undefined,
      mime: 'application/pdf',
      origin,
      selectedFile: undefined,
      storedFilename: 'a.pdf',
    })
    expect(preview).toMatchObject({ show: true, format: 'pdf', filename: 'a.pdf' })
    expect(preview.previewSrc).toBe('https://cdn.sanity.io/files/p/d/a.pdf')
    expect(preview.openHref).toBeUndefined()
    expect(preview.downloadSrc).toBeUndefined()
  })

  test('keeps toolbar links for saved text documents', () => {
    const links = {
      preview: 'https://cdn.sanity.io/files/p/d/a.txt',
      download: 'https://cdn.sanity.io/files/p/d/a.txt?dl=',
    }
    const preview = resolveDocumentPreview({
      links,
      localSrc: undefined,
      mime: 'text/plain',
      origin,
      selectedFile: undefined,
      storedFilename: 'a.txt',
    })
    expect(preview.openHref).toBe(links.preview)
    expect(preview.downloadSrc).toBe(links.download)
  })

  test('a selected file previews from its object URL and never offers a cross-origin open', () => {
    const selectedFile = new File(['{}'], 'data.json', { type: 'application/json' })
    const preview = resolveDocumentPreview({
      links: undefined,
      localSrc: 'blob:x',
      mime: '',
      origin,
      selectedFile,
      storedFilename: 'ignored',
    })
    expect(preview).toMatchObject({
      show: true,
      format: 'json',
      filename: 'data.json',
      downloadSrc: 'blob:x',
    })
    expect(preview.openHref).toBeUndefined()
  })

  test('shows nothing without a previewable format', () => {
    const preview = resolveDocumentPreview({
      links: { preview: 'https://a.test/x.bin', download: 'https://a.test/x.bin' },
      localSrc: undefined,
      mime: 'application/octet-stream',
      origin,
      selectedFile: undefined,
      storedFilename: 'x.bin',
    })
    expect(preview.show).toBe(false)
  })
})
